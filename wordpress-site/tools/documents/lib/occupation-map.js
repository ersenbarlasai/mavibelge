'use strict';
/**
 * Kurtarılmış meslek PDF'lerini yeni katalogdaki yeterliliklerle KANITA DAYALI eşleyen saf fonksiyonlar (G/Ç yok).
 *
 * Kanıt sırası (görev tanımı): 1) eski meslek sayfasındaki doğrudan PDF bağlantısı; 2) eski sayfa/revizyon ilişkisi;
 * 3) PDF içindeki MYK kodu + seviye; 4) destekleyici ad kanıtı. Karar FAIL-CLOSED'dır:
 *  - `dogrulandi`       : içerik kodu (temel+seviye) katalogda TEK yeterliliğe çözülür, bütün seviye sinyalleri aynı,
 *                         ad kontrolleri tutarlı ve eski sitede YAYIMLANMIŞ bir sayfa BUGÜN bu PDF'e bağlı
 *                         (koda sahip sayfaysa sayfa kodu içerik koduyla aynı).
 *  - `inceleme_gerekli` : eşleme adayı var ama en az bir çelişki/eksik kanıt var (bkz. notlar).
 *  - `eslesmedi`        : yeni katalogda karşılık yok, içerik kodu yok, ya da belge başka kuruluşa ait.
 * Yayın kararı `aday` YALNIZ `dogrulandi` + güncel bağlantı + revizyon farkı yok ise; aksi hâlde `beklet`.
 * Eşleme güveni GÜNCELLİK ONAYI DEĞİLDİR: `aday` belgeler de taslak olarak aktarılır ve müşteri onayı bekler.
 * BPF kısaltmaları (ör. IS4, TMOS3) HİÇBİR ZAMAN çözülmez; dosya adı yalnız T50 için ve yalnız ÇELİŞKİ işareti olarak okunur.
 */

const TYPE_LABELS = {
	inceleme_talimati: 'Belgelendirme Programı İnceleme Talimatı',
	inceleme_formu: 'Belgelendirme Programı İnceleme Formu',
	belgelendirme_programi: 'Belgelendirme Programı',
};

function foldTr(s) {
	return String(s || '')
		.replace(/[İIı]/g, 'I')
		.replace(/i/g, 'I')
		.replace(/[Şş]/g, 'S')
		.replace(/[Ğğ]/g, 'G')
		.replace(/[Üü]/g, 'U')
		.replace(/[Öö]/g, 'O')
		.replace(/[Çç]/g, 'C')
		.replace(/[Ââ]/g, 'A')
		.replace(/[Îî]/g, 'I')
		.replace(/[Ûû]/g, 'U')
		.toUpperCase();
}

function tokens(s) {
	return foldTr(s)
		.replace(/[^A-Z0-9]+/g, ' ')
		.trim()
		.split(' ')
		.filter((t) => t !== '' && t !== 'VE' && t !== 'SEVIYE');
}

function lev(a, b) {
	if (a === b) {
		return 0;
	}
	const m = a.length;
	const n = b.length;
	let prev = Array.from({ length: n + 1 }, (_, j) => j);
	for (let i = 1; i <= m; i++) {
		const cur = [i];
		for (let j = 1; j <= n; j++) {
			cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
		}
		prev = cur;
	}
	return prev[n];
}

/** Katalog adının her anlamlı belirteci aday belirteçlerde var mı (≥6 harfte 1 yazım farkı toleransı). */
function nameCovered(catalogName, candidateText) {
	const want = tokens(catalogName).filter((t) => !/^\d+$/.test(t));
	const have = tokens(candidateText);
	const misses = want.filter((w) => !have.some((h) => h === w || (w.length >= 6 && h.length >= 6 && lev(w, h) <= 1)));
	return { ok: misses.length === 0, misses };
}

/** T50 dosya adından ad/seviye İPUCU (kanıt değil): T50.<AD>-<SEVİYE>-<NİTELEYİCİ>-BELGELENDIRME-... */
function t50NameHint(fileName) {
	const m = /^T50\.(.+?)-BELGELENDIRME-/i.exec(fileName);
	if (!m) {
		return null;
	}
	const parts = m[1].split('-');
	const idx = parts.findIndex((p) => /^\d$/.test(p));
	return {
		name: (idx === -1 ? parts : parts.slice(0, idx)).join(' '),
		qualifier: idx === -1 ? '' : parts.slice(idx + 1).join(' '),
		level: idx === -1 ? null : Number(parts[idx]),
	};
}

function documentKind(fileName, analysis) {
	const t = analysis.document_title || '';
	if (/^BP-\d+-/i.test(fileName) || (!t && /BELGELENDIRME_PROGRAMI/i.test(fileName))) {
		return 'belgelendirme_programi';
	}
	if (/TALİMATI$/.test(t) || /^T50\./i.test(fileName)) {
		return 'inceleme_talimati';
	}
	if (/FORMU$/.test(t)) {
		return 'inceleme_formu';
	}
	return 'belgelendirme_programi';
}

function parseCode(code) {
	const m = /^(\d{2}UY\d{4})-(\d)(?:\/(\d{2}))?$/.exec(code || '');
	return m ? { base: m[1], level: Number(m[2]), rev: m[3] || null } : null;
}

/** Eski sayfa başlığındaki parantezli kapsam (yalnız bilinen biçim: "<Ad> (<kapsam>) Seviye N"). */
function scopeFromPageTitle(title, catalogName) {
	const m = /\(([^)]+)\)\s*Seviye\s*\d/i.exec(title || '');
	if (!m) {
		return '';
	}
	const inner = m[1].trim();
	return tokens(catalogName).join(' ').includes(tokens(inner).join(' ')) ? '' : inner;
}

/**
 * @param {object} input {files, analysis, evidence, qualifications, fees}
 * @returns {{rows: object[], missingLinked: object[]}}
 */
function classify(input) {
	const anaBy = new Map(input.analysis.map((a) => [a.uploads_rel, a]));
	const archiveSet = new Set(input.files.map((f) => f.uploads_rel));
	const feesByQual = {};
	input.fees.forEach((f) => {
		if (f.qualification_source_key) {
			(feesByQual[f.qualification_source_key] = feesByQual[f.qualification_source_key] || []).push(f);
		}
	});
	const rows = input.files.map((f) => {
		const a = anaBy.get(f.uploads_rel) || {};
		const notes = [];
		const kind = documentKind(f.file_name, a);
		const content = a.program_code ? { base: a.program_code.base, level: Number(a.program_code.level), rev: a.program_code.rev || null } : null;
		const current = input.evidence.pages.filter((p) => p.current_pdfs.includes(f.uploads_rel));
		const earlier = input.evidence.pages.filter((p) => p.earlier_revision_pdfs.includes(f.uploads_rel));
		const row = {
			uploads_rel: f.uploads_rel,
			file_name: f.file_name,
			sha256: f.sha256,
			size: f.size,
			page_count: a.page_count || null,
			document_kind: kind,
			document_type_label: TYPE_LABELS[kind],
			document_number: kind === 'inceleme_formu' && a.control_code ? a.control_code.doc_no : kind === 'inceleme_talimati' ? 'T50' : '',
			document_number_source: kind === 'inceleme_formu' && a.control_code ? 'pdf_metni' : kind === 'inceleme_talimati' ? 'dosya_adi' : '',
			version: a.control_code ? 'Rev.' + a.control_code.rev + ' / ' + a.control_code.date : '',
			encrypted: !!a.encrypted_info,
			content_code: content ? content.base + '-' + content.level + (content.rev ? '/' + content.rev : '') : null,
			program_line: a.program_line || null,
			old_pages_current: current.map((p) => ({ id: p.page_id, slug: p.slug, title: p.title, code: p.myk_code_in_title })),
			old_pages_earlier: earlier.map((p) => ({ id: p.page_id, slug: p.slug })),
			qualification_source_key: null,
			qualification_code: null,
			qualification_name: null,
			qualification_level: null,
			fee_source_keys: [],
			scope_note: '',
			confidence: 'eslesmedi',
			currency: current.length ? 'guncel_bagli' : earlier.length ? 'yerine_yenisi_konmus' : 'bagli_degil',
			decision: 'beklet',
			notes,
		};
		if (a.foreign_org_markers && a.foreign_org_markers.some((m) => /MC\s+Belgelendirme|Eğitim Hizmetleri Ticaret/i.test(m))) {
			notes.push('belge başka bir belgelendirme kuruluşuna ait (metinde kuruluş unvanı) — Mavi Belge belgesi değil');
			row.confidence = 'eslesmedi';
			return row;
		}
		if (!content) {
			notes.push('PDF içinde geçerli MYK kodu okunamadı (program satırı: ' + JSON.stringify(a.program_line || null) + ') — kod yazım hatası olabilir; otomatik eşlenmez');
		}
		const cands = content ? input.qualifications.filter((q) => {
			const c = parseCode(q.code);
			return c && c.base === content.base && c.level === content.level;
		}) : [];
		if (content && cands.length === 0) {
			notes.push('yeni katalogda ' + content.base + '-' + content.level + ' karşılığı yok');
			row.confidence = 'eslesmedi';
			return row;
		}
		if (cands.length > 1) {
			notes.push('içerik kodu katalogda birden çok yeterliliğe çözülüyor');
			row.confidence = 'inceleme_gerekli';
			return row;
		}
		if (!content) {
			// Kod yok: yalnız güncel sayfa koduyla ADAY gösterilir, karar inceleme.
			const pc = current.map((p) => parseCode(p.myk_code_in_title)).filter(Boolean)[0];
			if (pc) {
				const q = input.qualifications.find((x) => {
					const c = parseCode(x.code);
					return c && c.base === pc.base && c.level === pc.level;
				});
				if (q) {
					Object.assign(row, { qualification_source_key: q.source_key, qualification_code: q.code, qualification_name: q.name, qualification_level: q.level });
				}
			}
			row.confidence = row.qualification_source_key ? 'inceleme_gerekli' : 'eslesmedi';
			return row;
		}
		const q = cands[0];
		Object.assign(row, { qualification_source_key: q.source_key, qualification_code: q.code, qualification_name: q.name, qualification_level: q.level });
		row.fee_source_keys = (feesByQual[q.source_key] || []).map((x) => x.source_key).sort();
		let conflict = false;
		const textLevel = a.program_level_text ? Number(a.program_level_text) : null;
		if (textLevel !== null && textLevel !== content.level) {
			notes.push('PDF içinde kod seviyesi ' + content.level + ', metindeki "Seviye ' + textLevel + '" ile çelişiyor');
			conflict = true;
		}
		const contentName = nameCovered(q.name, a.program_line || '');
		if (!contentName.ok) {
			notes.push('PDF program satırındaki ad katalog adını karşılamıyor (eksik: ' + contentName.misses.join(', ') + ')');
			conflict = true;
		}
		const hint = t50NameHint(f.file_name);
		if (hint) {
			if (hint.level !== null && hint.level !== content.level) {
				notes.push('dosya adı seviye ' + hint.level + ' diyor, içerik/katalog seviye ' + content.level + ' — ad hatası olabilir; otomatik bağlanmaz');
				conflict = true;
			}
			// Dosya adındaki her ANLAMLI (>=4 harf) ad belirteci katalog adı/PDF program satırıyla karşılanmalı: karşılanmayan
			// belirteç ÇELİŞKİDİR (ör. ELEKTRONIK ≠ ELEKTRIK). Kodlu güncel eski sayfa başlığı da ad kanıtıdır (kesik program satırı). Eksik kelime (ör. "ARACI") ve kısa kısaltmalar (CRS, MHC) çelişki değildir.
			const known = tokens(q.name + ' ' + (a.program_line || '') + ' ' + current.filter((p) => p.myk_code_in_title).map((p) => p.title).join(' '));
			const contradicting = [];
			const typos = [];
			tokens(hint.name + ' ' + hint.qualifier).filter((t) => t.length >= 4 && !/^\d+$/.test(t)).forEach((t) => {
				if (known.includes(t)) {
					return;
				}
				if (t.length >= 6 && known.some((k) => k.length >= 6 && lev(t, k) <= 1)) {
					typos.push(t);
				} else {
					contradicting.push(t);
				}
			});
			if (contradicting.length) {
				notes.push('dosya adındaki meslek adı (' + hint.name + ') katalog/PDF adıyla çelişiyor (' + contradicting.join(', ') + ')');
				conflict = true;
			} else if (typos.length) {
				notes.push('dosya adında yazım hatası var (' + typos.join(', ') + '); içerik kodu ve ad kanıtı tutarlı');
			}
		} else if (/-BPF\.pdf$/i.test(f.file_name)) {
			const m = /(\d)-BPF\.pdf$/i.exec(f.file_name);
			if (m && Number(m[1]) !== content.level) {
				notes.push('BPF kısaltmasındaki rakam (' + m[1] + ') içerik seviyesiyle (' + content.level + ') farklı; kısaltma kanıt sayılmadı, içerik + sayfa kanıtı kullanıldı');
			}
		}
		const catRev = parseCode(q.code).rev;
		if (content.rev && catRev && content.rev !== catRev) {
			notes.push('PDF yeterlilik revizyonu ' + content.rev + ', yeni katalog revizyonu ' + catRev + ' — eski revizyon');
			row.revision_flag = 'eski_yeterlilik_revizyonu';
		}
		for (const p of current) {
			const pc = parseCode(p.myk_code_in_title);
			if (pc && (pc.base !== content.base || pc.level !== content.level)) {
				notes.push('eski sayfa ' + p.page_id + ' kodu ' + p.myk_code_in_title + ' ile PDF içerik kodu farklı');
				conflict = true;
			}
			if (pc) {
				const scope = scopeFromPageTitle(p.title, q.name);
				if (scope) {
					row.scope_note = scope;
				}
			} else {
				notes.push('eski sitede grup sayfasından bağlı (sayfa ' + p.page_id + ' "' + p.title + '")');
			}
		}
		for (const p of earlier) {
			if (!current.some((c) => c.page_id === p.page_id)) {
				const pageCode = parseCode((input.evidence.pages.find((x) => x.page_id === p.page_id) || {}).myk_code_in_title);
				if (pageCode && (pageCode.base !== content.base || pageCode.level !== content.level)) {
					notes.push('eski sayfa ' + p.page_id + ' revizyonunda YANLIŞ meslek sayfasına bağlanmıştı (sayfa kodu ' + pageCode.base + '-' + pageCode.level + ')');
				}
			}
		}
		if (row.currency === 'yerine_yenisi_konmus') {
			notes.push('eski sitede bu belge sayfadan kaldırılıp yerine yenisi konmuş (yalnız revizyon geçmişinde)');
		} else if (row.currency === 'bagli_degil') {
			notes.push('eski sitede hiçbir yayımlanmış sayfadan bağlı değil');
		}
		if (row.fee_source_keys.length > 1 && !row.scope_note) {
			notes.push('yeterliliğe birden çok tarife bağlı; belge kapsamı ayrıca belirtilmeli');
			conflict = true;
		}
		// Eşleme güveni (kanıt) ile güncellik (eski sitede güncel bağlı mı) AYRIDIR: yerine yenisi konmuş bir belge,
		// sayfa kanıtı tutarlıysa yine `dogrulandi` olabilir ama yayın kararı `beklet` olur. Hiç sayfa kanıtı yoksa inceleme.
		row.confidence = conflict || row.currency === 'bagli_degil' ? 'inceleme_gerekli' : 'dogrulandi';
		row.decision = row.confidence === 'dogrulandi' && row.currency === 'guncel_bagli' && !row.revision_flag ? 'aday' : 'beklet';
		return row;
	});
	// Aynı yeterlilik + aynı tür için birden çok aday: hepsi beklet (hangisinin güncel olduğu kurum kararıdır).
	const groups = {};
	rows.filter((r) => r.decision === 'aday').forEach((r) => {
		const k = r.qualification_source_key + '|' + r.document_kind;
		(groups[k] = groups[k] || []).push(r);
	});
	Object.values(groups).filter((g) => g.length > 1).forEach((g) => g.forEach((r) => {
		r.decision = 'beklet';
		r.confidence = 'inceleme_gerekli';
		r.notes.push('aynı yeterlilik ve türde birden çok aday belge');
	}));
	// Aynı yeterlilikte ayrıca beklenen başka belge varsa bilgi notu.
	rows.forEach((r) => {
		if (!r.qualification_source_key) {
			return;
		}
		const others = rows.filter((o) => o !== r && o.qualification_source_key === r.qualification_source_key);
		if (others.length) {
			r.notes.push('aynı yeterlilikte başka kurtarılmış belge: ' + others.map((o) => o.file_name + ' (' + o.decision + ')').join(', '));
		}
	});
	const missingLinked = [];
	input.evidence.pages.forEach((p) => {
		p.current_pdfs.filter((x) => !archiveSet.has(x) && /(^|\/)(T50\.|BP-\d+-)|-BPF\.pdf$/i.test(x)).forEach((x) => {
			missingLinked.push({ uploads_rel: x, page_id: p.page_id, slug: p.slug, title: p.title, page_code: p.myk_code_in_title });
		});
	});
	return { rows, missingLinked };
}

/** Paket içi güvenli dosya adı (özgün ad ASCII ve güvenliyse aynen; değilse sha önekli normalize). */
function packageFileName(row) {
	if (/^[A-Za-z0-9][A-Za-z0-9._-]{0,180}\.pdf$/.test(row.file_name)) {
		return row.file_name;
	}
	return row.sha256.slice(0, 12) + '-' + foldTr(row.file_name).replace(/[^A-Z0-9.]+/g, '-').replace(/\.PDF$/, '.pdf');
}

function sourceKey(row) {
	return 'document:' + row.qualification_code.replace(/\/\d{2}$/, '') + ':' + row.document_kind.replace(/_/g, '-');
}

function title(row) {
	const scope = row.scope_note ? ' (' + row.scope_note + ')' : '';
	return row.qualification_name + scope + ' Seviye ' + row.qualification_level + ' — ' + row.document_type_label;
}

module.exports = { TYPE_LABELS, foldTr, tokens, lev, nameCovered, t50NameHint, documentKind, parseCode, classify, packageFileName, sourceKey, title };
