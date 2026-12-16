#!/usr/bin/env node
'use strict';
/**
 * 2026-12-09 — meslek grubu (fiyat tarifesi grubu) düzeltmesi: GERÇEK WordPress + GERÇEK HTTP (admin-ajax, gerçek çerez/nonce) testi.
 * Başlangıç: group-correction.sh'in 0.5.6 ile kurduğu ESKİ canlı durumu (14 grup, liman -> İş Makineleri, elektrik -> Enerji,
 * 103 ücret Faz 15 yayıncısıyla yayında, bir yönetici fiyat düzenlemesi). Çerez/nonce değerleri ekrana basılmaz.
 * Kullanım: node group-correction-test.js <çıktı-dizini> <repo-kökü>
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { launch } = require('./lib/cdp.js');

const BASE = 'http://127.0.0.1:18673';
const WP = 'mbruntime6b2-wp-1';
const PAGE = '/wp-admin/tools.php?page=mavibelge-core-import-dry-run';
const AJAX = '/wp-admin/admin-ajax.php';
const OUT = process.argv[2];
const REPO = process.argv[3];
const DATA = path.join(REPO, 'wordpress-site', 'data', 'content');
const CORR = JSON.parse(fs.readFileSync(path.join(DATA, 'tariff-group-corrections.json'), 'utf8'));
const FEES = JSON.parse(fs.readFileSync(path.join(DATA, 'fees.manifest.json'), 'utf8')).records;
// 2026-12-10 — fiyat düzeltme katmanı: eski (düzeltme öncesi) veride bu ücretlerin tutarı farklıdır; tam önizlemede
// YALNIZ bunlar güvenli güncelleme (safe_update) olarak görünür ve yayıncıda "not_unchanged" sayılır.
const PRICE_KEYS = Array.from(new Set(JSON.parse(fs.readFileSync(path.join(DATA, 'tariff-price-corrections.json'), 'utf8')).fee_price_changes.map((c) => c.source_key))).sort();
const EDITED = 'fee:enerji:3:elektrik-tesisatcisi';
let pass = 0;
let fail = 0;

function check(label, cond, detail) {
	if (cond) {
		pass++;
		console.log('PASS  ' + label);
	} else {
		fail++;
		console.log('FAIL  ' + label + (detail ? '  [' + String(detail).slice(0, 400) + ']' : ''));
	}
}
const dec = (s) => String(s).replace(/&#0?39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#8211;/g, '–').replace(/&#8212;/g, '—').replace(/&#038;/g, '&').replace(/&amp;/g, '&');
const text = (html) => dec(String(html).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
function sh(cmd) {
	return execFileSync('docker', ['exec', WP, 'sh', '-c', cmd], { encoding: 'utf8' });
}
function marker(name, on) {
	sh(on ? `touch /tmp/${name} && chmod 644 /tmp/${name}` : `rm -f /tmp/${name}`);
}
function fxFile(phase) {
	return execFileSync('docker', ['exec', '-u', 'www-data', WP, 'wp', '--path=/var/www/html', '--require=/opt/mb-runtime/fixture-env.php', 'eval-file', '/opt/mb-runtime/group-correction-fixtures.php', phase], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).trim();
}
function fxEval(php) {
	return execFileSync('docker', ['exec', '-u', 'www-data', WP, 'wp', '--path=/var/www/html', '--require=/opt/mb-runtime/fixture-env.php', 'eval', php], { encoding: 'utf8' }).trim();
}
const snap = () => JSON.parse(fxFile('snap'));
const sig = () => fxFile('sig');
function jar(user) {
	const j = JSON.parse(fs.readFileSync(path.join(OUT, 'state', 'cookies-' + user + '.json'), 'utf8'));
	return Object.entries(j).map(([k, v]) => k + '=' + v).join('; ');
}
async function req(method, url, opts) {
	opts = opts || {};
	const headers = {};
	if (opts.user) headers.Cookie = jar(opts.user);
	let body;
	if (opts.form) {
		body = new URLSearchParams(opts.form).toString();
		headers['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8';
	}
	const res = await fetch(url.indexOf('http') === 0 ? url : BASE + url, { method, headers, body, redirect: 'manual' });
	const t = await res.text();
	let json = null;
	try {
		json = JSON.parse(t);
	} catch (e) {
		json = null;
	}
	return { status: res.status, body: t, json };
}
let nonces = {};
const ajax = (action, fields, user) => req('POST', AJAX, { user: user || 'mbadmin', form: Object.assign({ action: 'mavibelge_import_' + action, mb_import_nonce: nonces[action] }, fields || {}) });
function dump(name, body) {
	fs.writeFileSync(path.join(OUT, 'debug-' + name), typeof body === 'string' ? body : JSON.stringify(body, null, 1));
}
const phrase = (mode, digest) => (mode === 'apply' ? 'GRUP DUZELT ' : 'GRUP DUZELTME GERI AL ') + digest.slice(0, 12);

/** Sınav Ücretleri tablosu: satır adları + sektör adı (tüm sayfalar). */
async function feeRows(base, sector) {
	const rows = [];
	for (let p = 1; p <= 30; p++) {
		const u = new URL(base);
		if (sector) u.searchParams.set('mb_sector', sector);
		if (p > 1) u.searchParams.set('mb_page', String(p));
		const r = await req('GET', u.toString());
		const t0 = r.body.indexOf('<table class="data-table fee-table">');
		if (t0 === -1) break;
		const seg = r.body.slice(r.body.indexOf('<tbody>', t0), r.body.indexOf('</tbody>', t0));
		const got = (seg.match(/<tr>[\s\S]*?<\/tr>/g) || []).map((tr) => {
			const tds = (tr.match(/<td>[\s\S]*?<\/td>/g) || []).map((c) => c.replace(/^<td>|<\/td>$/g, ''));
			return { name: text(tds[0]), level: text(tds[2]), sector: text(tds[3]) };
		});
		if (!got.length) break;
		rows.push(...got);
		if (!/<a class="page-btn page-next"[^>]*rel="next"/.test(r.body)) break;
	}
	return rows;
}
const expectedIn = (slug) => FEES.filter((f) => f.sector_slug === slug);
const oldSlugOf = Object.fromEntries(CORR.fee_group_changes.map((c) => [c.source_key, c.from]));
const expectedOldIn = (slug) => FEES.filter((f) => (oldSlugOf[f.source_key] || f.sector_slug) === slug);

(async () => {
	/* ---------------- 0) ESKİ CANLI DURUM (0.5.6 ile kuruldu) ---------------- */
	const old = JSON.parse(fs.readFileSync(path.join(OUT, 'old.json'), 'utf8'));
	check('kurulum: eski durum 0.5.6 eklentisiyle kuruldu (HEAD kodu + HEAD verisi); 103 ücret yayına hazırdı', old.ok === true && old.version === '0.5.6' && old.fee_publish_ready === 103, JSON.stringify(old));
	const s0 = snap();
	const fees0 = Object.values(s0.fees);
	check('eski durum: çalışan eklenti artık 0.5.7 veya sonrası (0.5.8: meslek belgeleri); 14 grup (Elektrik YOK); 83 yeterlilik; 103 ücret yayında + aktif + yayıncı işaretli',
		['0.5.7', '0.5.8', '0.5.9'].includes(s0.version) && Object.keys(s0.terms).length === 14 && !s0.terms.elektrik && Object.keys(s0.quals).length === 83 && fees0.length === 103
		&& fees0.every((f) => f.status === 'publish' && f.record_status === 'active' && f.marker !== ''), JSON.stringify([s0.version, Object.keys(s0.terms)]));
	check('eski durum (müşteri şikâyeti): liman meslekleri İş Makineleri\'nde, elektrik meslekleri Enerji\'de', CORR.fee_group_changes.every((c) => s0.fees[c.source_key].sector === c.from));
	const oldIsMak = await feeRows(s0.fee_list, 'is-makineleri');
	check('eski durum ziyaretçi: Sınav Ücretleri "İş Makineleri" filtresinde Liman/MHC meslekleri GÖRÜNÜYORDU (hata yeniden üretildi)', oldIsMak.length === expectedOldIn('is-makineleri').length && oldIsMak.some((r) => /Liman|MHC/.test(r.name)), oldIsMak.length);

	/* ---------------- 1) yönetici sayfası ve yetki ---------------- */
	marker('mbfx-https', false);
	const page = await req('GET', PAGE, { user: 'mbadmin' });
	const m = page.body.match(/var mbImportApply = (\{[\s\S]*?\});/);
	const cfg = m ? JSON.parse(m[1]) : null;
	check('yönetici sayfası 200; "7) Meslek grubu düzeltmesi" bölümü + önizleme düğmesi; yirmi bir action (0.5.8: +belge aktarımı, 0.5.9: +tarife meslekleri) + action-özel nonce',
		page.status === 200 && /7\) Meslek grubu/.test(page.body) && /id="mb-preview-group-correction"/.test(page.body) && !!cfg && Object.keys(cfg.actions).length === 21 && !!cfg.nonces.preview_group_correction && !!cfg.nonces.apply_group_correction && !!cfg.nonces.rollback_group_correction,
		page.status);
	if (!cfg) {
		console.log('\n' + pass + '/' + (pass + fail) + ' grup düzeltme runtime testi geçti (yapılandırma yok).');
		process.exit(1);
	}
	nonces = cfg.nonces;
	marker('mbfx-https', true);
	// run seviyesi yalnız staging ortamında (üretimde ayrıca üretim sabitleri + birebir host gerekir).
	marker('mbfx-env-staging', true);
	for (const u of ['mbeditor', 'mbsubscriber']) {
		const r = await ajax('preview_group_correction', {}, u);
		check('yetki: ' + u + ' önizleme isteği reddedilir (403, veri yok)', r.status === 403 && !(r.json && r.json.rows), r.status);
	}
	const anon = await req('POST', AJAX, { form: { action: 'mavibelge_import_preview_group_correction', mb_import_nonce: nonces.preview_group_correction } });
	check('yetki: oturumsuz istek veri döndürmez', !(anon.json && anon.json.rows), anon.status);
	const badNonce = await ajax('preview_group_correction', { mb_import_nonce: nonces.apply_group_correction });
	check('nonce: başka action\'ın nonce\'ı ile önizleme reddedilir', badNonce.status === 403 && !(badNonce.json && badNonce.json.rows), badNonce.status);
	marker('mbfx-imp-apply', false);
	marker('mbfx-imp-admin', false);

	/* ---------------- 2) önizleme: SALT OKUNUR ---------------- */
	const sigA = sig();
	const pv = await ajax('preview_group_correction');
	const P = pv.json || {};
	const rows = Object.fromEntries((P.rows || []).map((r) => [r.source_key, r]));
	check('önizleme SALT OKUNUR: katalog/meta/terim/audit/run/option imzası DEĞİŞMEDİ', sig() === sigA);
	check('önizleme: 36 satır (1 yeni grup + 5 grup alanı + 15 yeterlilik + 15 ücret); 35 uygulanacak + 1 yerel düzenlemeli; engel 0',
		pv.status === 200 && P.ok === true && P.summary.total === 36 && P.summary.ready === 36 && P.summary.blocked === 0 && P.rows.filter((r) => r.status === 'ready_local_edits').length === 1 && P.rows.filter((r) => r.status === 'ready').length === 35,
		JSON.stringify(P.summary));
	check('önizleme satırı: kayıt ID, eski/yeni grup, değişen alan, kısa taban hash, yayın işareti (liman RTG: 17UY0268-3)',
		rows['fee:is-makineleri:3:liman-rtg-operatoru'] && rows['fee:is-makineleri:3:liman-rtg-operatoru'].target_id === s0.fees['fee:is-makineleri:3:liman-rtg-operatoru'].id
		&& rows['fee:is-makineleri:3:liman-rtg-operatoru'].from === 'is-makineleri' && rows['fee:is-makineleri:3:liman-rtg-operatoru'].to === 'lojistik'
		&& JSON.stringify(rows['fee:is-makineleri:3:liman-rtg-operatoru'].changed_fields) === '["sector_slug"]' && rows['fee:is-makineleri:3:liman-rtg-operatoru'].marker_rebind === true
		&& rows['fee:is-makineleri:3:liman-rtg-operatoru'].stored_hash.length === 12 && rows['fee:is-makineleri:3:liman-rtg-operatoru'].blocker === null,
		JSON.stringify(rows['fee:is-makineleri:3:liman-rtg-operatoru']));
	check('önizleme: Elektrik "yeni"; Mobil Vinç yeterliliği İş Makineleri -> İş Makineleri + Lojistik; yönetici düzenlemeli ücret "yerel düzenlemeler korunur"',
		rows['sector:elektrik'] && rows['sector:elektrik'].action === 'create' && rows['sector:elektrik'].target_id === null
		&& JSON.stringify(rows['qualification:12UY0061-3/04'].from) === '["is-makineleri"]' && JSON.stringify(rows['qualification:12UY0061-3/04'].to) === '["is-makineleri","lojistik"]'
		&& rows[EDITED].status === 'ready_local_edits', JSON.stringify([rows['sector:elektrik'], rows[EDITED] && rows[EDITED].status]));
	check('önizleme: apply sabitleri KAPALIYKEN uygulama ifadesi verilir ama uygulama reddedilir', !!P.apply_phrase && P.apply_phrase === phrase('apply', P.plan_digest));
	let r = await ajax('apply_group_correction', { plan_digest: P.plan_digest, confirm_phrase: P.apply_phrase });
	check('apply sabitleri kapalı -> reddedilir, yazma YOK', r.status === 403 && sig() === sigA, r.status + ' ' + r.body.slice(0, 120));
	marker('mbfx-imp-apply', true);
	marker('mbfx-imp-admin', true);
	r = await ajax('apply_group_correction', { plan_digest: P.plan_digest, confirm_phrase: 'GRUP DUZELT 000000000000' });
	check('yanlış onay ifadesi -> confirmation_phrase_mismatch, yazma YOK', r.json && r.json.ok === false && r.json.error_code === 'confirmation_phrase_mismatch' && sig() === sigA, r.body.slice(0, 160));
	r = await ajax('apply_group_correction', { plan_digest: 'a'.repeat(64), confirm_phrase: phrase('apply', 'a'.repeat(64)) });
	check('eski/yanlış önizleme özeti -> reddedilir (confirmation_mismatch), yazma YOK', r.json && r.json.ok === false && r.json.error_code === 'confirmation_mismatch' && sig() === sigA, r.body.slice(0, 160));

	/* ---------------- 3) uygula ---------------- */
	// Önbellek açık: ziyaretçi sayfası önce ısıtılır; uygulama sonrası güncel veri görünmeli (nesil önbelleği geçersizleşir).
	await req('GET', '/');
	await feeRows(s0.fee_list, 'lojistik');
	r = await ajax('apply_group_correction', { plan_digest: P.plan_digest, confirm_phrase: P.apply_phrase });
	check('uygula: ok, completed, 36 kayıt', r.json && r.json.ok === true && r.json.status === 'completed' && r.json.processed === 36, r.body.slice(0, 200));
	const s1 = snap();
	const fees1 = s1.fees;
	const changedFees = Object.keys(fees1).filter((k) => fees1[k].sector !== s0.fees[k].sector);
	check('ücretler: YALNIZ 15 ücretin grubu değişti, hepsi düzeltme belgesindeki hedefte',
		changedFees.length === 15 && CORR.fee_group_changes.every((c) => fees1[c.source_key].sector === c.to), JSON.stringify(changedFees));
	check('ücretler: 103 kaydın ad/fiyat/seçenek/düzey/kod/KDV/basım/kaynak meta özeti, başlık, durum ve kayıt durumu AYNI; hiçbiri yayından kalkmadı; kayıt sayısı 103 (yinelenme yok)',
		Object.keys(fees1).length === 103 && Object.keys(fees1).every((k) => fees1[k].rest === s0.fees[k].rest && fees1[k].status === 'publish' && fees1[k].record_status === 'active' && fees1[k].id === s0.fees[k].id && JSON.stringify(fees1[k].options) === JSON.stringify(s0.fees[k].options)));
	check('yönetici fiyat düzenlemesi KORUNDU (12.500,00 TL = 1250000 kuruş)', fees1[EDITED].options[0].amount_kurus === 1250000);
	check('yayın işaretleri: düzeltilen 15 ücretin işareti yeni içerik özetine bağlandı (değişti); diğer 88 ücretin işareti ve tabanı AYNI',
		changedFees.every((k) => fees1[k].marker !== s0.fees[k].marker && fees1[k].hash !== s0.fees[k].hash) && Object.keys(fees1).filter((k) => !changedFees.includes(k)).every((k) => fees1[k].marker === s0.fees[k].marker && fees1[k].hash === s0.fees[k].hash));
	check('gruplar: 15 terim (Elektrik eklendi, terim SİLİNMEDİ); Elektrik bolt + Enerji\'nin elektrikçi görseli; Enerji flame + görselsiz',
		Object.keys(s1.terms).length === 15 && s1.terms.elektrik && s1.terms.elektrik.name === 'Elektrik' && s1.terms.elektrik.icon === 'bolt' && s1.terms.elektrik.image === s0.terms.enerji.image && s0.terms.enerji.image !== '' && s0.terms.enerji.image !== '0'
		&& s1.terms.enerji.icon === 'flame' && (s1.terms.enerji.image === '0' || s1.terms.enerji.image === '') && Object.keys(s0.terms).every((k) => s1.terms[k].id === s0.terms[k].id && s1.terms[k].url === s0.terms[k].url),
		JSON.stringify([s1.terms.elektrik, s1.terms.enerji]));
	const descChanged = Object.keys(s0.terms).filter((k) => s1.terms[k].description !== s0.terms[k].description).sort();
	check('gruplar: yalnız makine/metal/lojistik/is-makineleri/enerji açıklaması değişti; diğer 9 grup birebir aynı', JSON.stringify(descChanged) === JSON.stringify(['enerji', 'is-makineleri', 'lojistik', 'makine', 'metal']), JSON.stringify(descChanged));
	const qChanged = Object.keys(s1.quals).filter((k) => JSON.stringify(s1.quals[k].groups) !== JSON.stringify(s0.quals[k].groups));
	check('yeterlilikler: YALNIZ 15 yeterliliğin grubu değişti; başlık/kod/düzey/içerik/durum AYNI; 83 kayıt (sahte ikinci Mobil Vinç yok)',
		qChanged.length === 15 && Object.keys(s1.quals).length === 83 && Object.keys(s1.quals).every((k) => s1.quals[k].rest === s0.quals[k].rest && s1.quals[k].status === s0.quals[k].status && s1.quals[k].id === s0.quals[k].id)
		&& CORR.qualification_group_changes.every((c) => JSON.stringify(s1.quals[c.source_key].groups) === JSON.stringify(c.to.slice().sort())), JSON.stringify(qChanged));
	check('Mobil Vinç (12UY0061-3/04): TEK yeterlilik kaydı iki grupta (is-makineleri + lojistik)', JSON.stringify(s1.quals['qualification:12UY0061-3/04'].groups) === '["is-makineleri","lojistik"]');
	check('audit: import_group_correction_applied kaydı yazıldı; durum (geri alma) kaydı tutuluyor', (s1.audit.import_group_correction_applied || 0) >= 1 && s1.state === true, JSON.stringify(s1.audit));

	// tam içe aktarma önizlemesi: yalnız yönetici düzenlemesi çakışma
	r = await ajax('preview_stage', { stage: 'all' });
	const sum = r.json && r.json.summary;
	const updates = ((r.json && r.json.entries) || []).filter((e) => 'update' === e.decision);
	check('tam içe aktarma önizlemesi (201 kayıt): oluşturma 0, engel 0; çakışma YALNIZ yönetici düzenlemesi (1); güncelleme YALNIZ fiyat katmanındaki ücretler (' + PRICE_KEYS.length + ', safe_update); düzenleme yeni taban olarak benimsenmedi',
		!!sum && sum.total === 201 && sum.operations.create === 0 && sum.operations.update === PRICE_KEYS.length && sum.operations.blocked === 0 && sum.operations.conflict === 1 && sum.operations.unchanged === 200 - PRICE_KEYS.length
		&& JSON.stringify(updates.map((e) => e.source_key).sort()) === JSON.stringify(PRICE_KEYS) && updates.every((e) => 'fee' === e.type && 'safe_update' === e.reason), JSON.stringify(sum) + ' ' + JSON.stringify(updates));
	r = await ajax('preview_fee_publish');
	const fs1 = r.json && r.json.summary;
	check('Faz 15 yayıncı: 103 karar yayın; ' + (102 - PRICE_KEYS.length) + ' ücret "araçla yayında" (geri alınabilir); yönetici düzenlemeli 1 ücret + fiyatı güncellenecek ' + PRICE_KEYS.length + ' ücret not_unchanged (yayında kalır)',
		!!fs1 && fs1.published === 102 - PRICE_KEYS.length && fs1.deactivatable === 102 - PRICE_KEYS.length && fs1.not_unchanged === 1 + PRICE_KEYS.length, JSON.stringify(fs1));

	/* ---------------- 4) ziyaretçi sayfaları (önbellek açık) ---------------- */
	// Ziyaretçi düz HTTP ile gelir; https işareti açık kalırsa WordPress bağlantıları https:// üretir (yalnız test ortamı).
	marker('mbfx-https', false);
	const isMak = await feeRows(s1.fee_list, 'is-makineleri');
	const loj = await feeRows(s1.fee_list, 'lojistik');
	const elek = await feeRows(s1.fee_list, 'elektrik');
	const ener = await feeRows(s1.fee_list, 'enerji');
	const all = await feeRows(s1.fee_list, '');
	check('Sınav Ücretleri: toplam 103 satır (yayından kalkan/yinelenen yok)', all.length === 103, all.length);
	check('Sınav Ücretleri İş Makineleri: Liman/Terminal/MHC YOK, İş Makineleri Grubu Mobil Vinç VAR, sayı kaynakla aynı',
		isMak.length === expectedIn('is-makineleri').length && !isMak.some((x) => /Liman|Terminal Çekici|MHC/.test(x.name)) && isMak.some((x) => x.name === 'Mobil Vinç Operatörü (İş Makineleri Grubu)'), JSON.stringify(isMak.map((x) => x.name)));
	check('Sınav Ücretleri Lojistik: liman meslekleri + MHC Mobil Vinç, sektör adı Lojistik, İş Makineleri Grubu Mobil Vinç YOK',
		loj.length === expectedIn('lojistik').length && loj.some((x) => /Liman RTG/.test(x.name)) && loj.some((x) => x.name === 'Mobil Vinç Operatörü (MHC, Sahil ve Gemi Vinci)') && !loj.some((x) => x.name === 'Mobil Vinç Operatörü (İş Makineleri Grubu)') && loj.every((x) => x.sector === 'Lojistik'), JSON.stringify(loj.map((x) => x.name)));
	check('Sınav Ücretleri Elektrik: 5 elektrik ücreti; Enerji: yalnız kazan/kızgın yağ (elektrik YOK)',
		elek.length === 5 && elek.every((x) => x.sector === 'Elektrik') && ener.length === expectedIn('enerji').length && !ener.some((x) => /Elektri/.test(x.name)), JSON.stringify([elek.map((x) => x.name), ener.map((x) => x.name)]));
	const home = await req('GET', '/');
	const cards = (home.body.match(/<a class="sector-card" href="[^"]+"/g) || []).length;
	if (!(home.body.indexOf('href="' + s1.terms.elektrik.url + '"') !== -1 && /\b15\b/.test(text(home.body)))) dump('home.html', home.body + '\n<!-- elektrik url: ' + s1.terms.elektrik.url + ' -->');
	check('anasayfa: 15 grup kartı, Elektrik kartı gerçek arşive bağlı, sayaç metni 15 (önbellek geçersizleşti)', home.status === 200 && cards === 15 && home.body.indexOf('href="' + s1.terms.elektrik.url + '"') !== -1 && /\b15\b/.test(text(home.body)), cards);
	for (const slug of ['elektrik', 'lojistik', 'is-makineleri', 'enerji']) {
		const a = await req('GET', s1.terms[slug].url);
		check('grup arşivi ' + slug + ': 200 (eski URL korunur), PHP uyarısı yok', a.status === 200 && !/(Warning|Notice|Deprecated|Fatal error):/.test(a.body), a.status);
	}
	const elekArc = await req('GET', s1.terms.elektrik.url);
	check('Elektrik arşivi: Elektrik Tesisatçısı yeterliliği listelenir', /Elektrik Tesisatçısı/.test(dec(elekArc.body)));
	const mv = await req('GET', s1.quals['qualification:12UY0061-3/04'].url);
	if (mv.body.indexOf('href="' + s1.terms.lojistik.url + '"') === -1) dump('mobil-vinc.html', mv.body);
	check('Mobil Vinç yeterlilik detayı: iki grup bağlantısı (İş Makineleri + Lojistik) gerçek arşivlere', mv.status === 200 && mv.body.indexOf('href="' + s1.terms['is-makineleri'].url + '"') !== -1 && mv.body.indexOf('href="' + s1.terms.lojistik.url + '"') !== -1);
	const mhcId = String(fees1['fee:is-makineleri:3:mobil-vinc-operatoru-mhc-sahil-ve-gemi-vinci'].id);
	const app = await req('GET', s1.apply_form + '?ucret=' + mhcId);
	const sel = (app.body.match(new RegExp('<select id="(?:mbf-application-qualification|mb-preview-qualification)"[^>]*>[\\s\\S]*?<\\/select>')) || [''])[0];
	const selected = (sel.match(/<option value="([^"]+)"[^>]*selected[^>]*>/g) || []).map((o) => o.match(/value="([^"]+)"/)[1]);
	if (!selected.length) dump('basvuru.html', app.status + ' ' + s1.apply_form + '\n' + app.body);
	check('Faz 16 başvuru: ?ucret=<MHC Mobil Vinç> yalnız o tarifeyi seçer; liste 103 meslek (form kapalıysa önizleme listesi, aynı kaynak)', app.status === 200 && JSON.stringify(selected) === JSON.stringify([mhcId]) && (sel.match(/<option value="\d+"/g) || []).length === 103, JSON.stringify(selected));

	/* ---------------- 5) ikinci çalıştırma: no-op ---------------- */
	marker('mbfx-https', true);
	const pv2 = (await ajax('preview_group_correction')).json;
	check('ikinci önizleme: 36 "zaten düzeltilmiş", uygulanacak 0, uygulama ifadesi yok; geri alma kullanılabilir (36, engel 0)',
		pv2.ok === true && pv2.summary.applied === 36 && pv2.summary.ready === 0 && pv2.apply_phrase === null && pv2.rollback.available === true && pv2.rollback.rows.length === 36 && pv2.rollback.blocked === 0 && !!pv2.rollback_phrase, JSON.stringify(pv2.summary));
	const sigB = sig();
	r = await ajax('apply_group_correction', { plan_digest: pv2.plan_digest, confirm_phrase: phrase('apply', pv2.plan_digest) });
	check('ikinci uygulama: no-op (ok, 0 kayıt), veritabanı DEĞİŞMEDİ', r.json && r.json.ok === true && r.json.processed === 0 && sig() === sigB, r.body.slice(0, 160));

	/* ---------------- 6) geri al ---------------- */
	const rtgId = fees1['fee:is-makineleri:3:liman-rtg-operatoru'].id;
	fxEval('update_post_meta( ' + rtgId + ", '_mb_sector_slug', 'is-makineleri' );");
	const pv3 = (await ajax('preview_group_correction')).json;
	check('arada değişiklik: geri alma önizlemesi 1 engel (changed_since_apply), geri alma ifadesi verilmez', pv3.rollback.blocked === 1 && pv3.rollback_phrase === null && pv3.rollback.rows.some((x) => x.status === 'changed_since_apply'), JSON.stringify(pv3.rollback.blocked));
	const sigC = sig();
	r = await ajax('rollback_group_correction', { rollback_digest: pv3.rollback.rollback_digest, confirm_phrase: phrase('rollback', pv3.rollback.rollback_digest) });
	check('arada değişiklikle geri alma REDDEDİLİR (changed_since_apply), hiçbir şey yazılmaz', r.json && r.json.ok === false && r.json.error_code === 'changed_since_apply' && sig() === sigC, r.body.slice(0, 160));
	fxEval('update_post_meta( ' + rtgId + ", '_mb_sector_slug', 'lojistik' );");
	const pv4 = (await ajax('preview_group_correction')).json;
	r = await ajax('rollback_group_correction', { rollback_digest: pv4.rollback.rollback_digest, confirm_phrase: 'GRUP DUZELTME GERI AL 000000000000' });
	check('geri alma: yanlış ifade reddedilir', r.json && r.json.ok === false && r.json.error_code === 'confirmation_phrase_mismatch');
	r = await ajax('rollback_group_correction', { rollback_digest: pv4.rollback.rollback_digest, confirm_phrase: pv4.rollback_phrase });
	check('geri alma: ok, 36 kayıt', r.json && r.json.ok === true && r.json.processed === 36, r.body.slice(0, 200));
	const s2 = snap();
	const strip = (s) => JSON.stringify({ terms: s.terms, quals: s.quals, fees: s.fees });
	check('geri alma sonrası: grup/yeterlilik/ücret durumu ESKİ hâle BİREBİR (hash, yayın işareti, fiyat düzenlemesi dahil); Elektrik terimi kaldırıldı', strip(s2) === strip(s0) && !s2.terms.elektrik && s2.state === false);
	check('audit: import_group_correction_rolled_back yazıldı (uygulama ile aynı batch sayısı)', (s2.audit.import_group_correction_rolled_back || 0) >= 1 && s2.audit.import_group_correction_rolled_back === s1.audit.import_group_correction_applied, JSON.stringify(s2.audit));
	const isMakBack = await feeRows(s2.fee_list, 'is-makineleri');
	check('geri alma sonrası ziyaretçi: İş Makineleri filtresi eski hâline döndü (önbellek geçersizleşti)', isMakBack.length === expectedOldIn('is-makineleri').length, isMakBack.length);

	/* ---------------- 7) yeniden uygula ---------------- */
	const pv5 = (await ajax('preview_group_correction')).json;
	r = await ajax('apply_group_correction', { plan_digest: pv5.plan_digest, confirm_phrase: pv5.apply_phrase });
	const s3 = snap();
	const norm = (s) => JSON.stringify({ fees: Object.fromEntries(Object.entries(s.fees).map(([k, v]) => [k, Object.assign({}, v)])), quals: Object.fromEntries(Object.entries(s.quals).map(([k, v]) => [k, v.groups.includes('elektrik') ? Object.assign({}, v, { hash: '' }) : v])), terms: Object.fromEntries(Object.entries(s.terms).map(([k, v]) => [k, Object.assign({}, v, { id: 0, url: '', count: 0 })])) });
	if (norm(s3) !== norm(s1)) { dump('s1.json', s1); dump('s3.json', s3); }
	check('yeniden uygulama: ok (36) ve sonuç ilk uygulamayla birebir (Elektrik terim kimliği ve ona bağlı 5 yeterlilik taban hash’i hariç: hash terim ID’sini içerir)', r.json && r.json.ok === true && r.json.processed === 36 && norm(s3) === norm(s1), r.body.slice(0, 160));
	check('yeniden uygulama: Elektrik dışındaki 78 yeterliliğin taban hash’i ilk uygulamayla AYNI', Object.keys(s1.quals).filter((k) => !s1.quals[k].groups.includes('elektrik')).every((k) => s3.quals[k].hash === s1.quals[k].hash));

	/* ---------------- 8) gerçek Chrome: yönetim ekranı + ziyaretçi (masaüstü + 375 px) ---------------- */
	const shots = path.join(OUT, 'screens');
	fs.mkdirSync(shots, { recursive: true });
	const b = await launch();
	try {
		marker('mbfx-https', false);
		for (const [name, value] of Object.entries(JSON.parse(fs.readFileSync(path.join(OUT, 'state', 'cookies-mbadmin.json'), 'utf8')))) {
			await b.send('Network.setCookie', { url: BASE + '/', name, value: decodeURIComponent(value), path: '/' });
		}
		await b.viewport(1366, 900);
		await b.goto(BASE + PAGE);
		marker('mbfx-https', true);
		await b.eval("document.getElementById('mb-preview-group-correction').scrollIntoView(), document.getElementById('mb-preview-group-correction').click(), true");
		let ui = null;
		for (let i = 0; i < 60; i++) {
			await new Promise((res) => setTimeout(res, 250));
			ui = await b.eval("(() => { const box = document.getElementById('mb-group-correction-result'); const t = box && box.querySelector('table'); return t ? { rows: t.querySelectorAll('tbody tr').length, head: Array.from(t.querySelectorAll('th')).map(h => h.textContent), text: box.textContent.slice(0, 200), rbVisible: getComputedStyle(document.getElementById('mb-group-rollback-confirm')).display !== 'none' } : null; })()");
			if (ui) break;
		}
		await b.screenshot(path.join(shots, 'admin-group-correction-desktop.png'));
		check('Chrome yönetim: önizleme düğmesi 36 satırlık tablo çizer; sütunlar kayıt ID/eski/yeni/değişen alanlar/durum/hash/yayın işareti; geri alma onayı görünür',
			!!ui && ui.rows === 36 && ['Kayıt ID', 'Eski', 'Yeni', 'Değişen alanlar', 'Durum', 'Taban hash (eski → yeni)', 'Yayın işareti'].every((h) => ui.head.includes(h)) && ui.rbVisible, JSON.stringify(ui));
		await b.viewport(375, 812);
		await b.screenshot(path.join(shots, 'admin-group-correction-375.png'));
		marker('mbfx-https', false);
		await b.send('Network.clearBrowserCookies');
		await b.goto(BASE + '/');
		const hm = await b.eval("({ over: document.documentElement.scrollWidth - window.innerWidth, cards: document.querySelectorAll('a.sector-card').length, elek: Array.from(document.querySelectorAll('a.sector-card')).some(a => /Elektrik/.test(a.textContent)) })");
		await b.screenshot(path.join(shots, 'home-375.png'), true);
		check('Chrome 375 px anasayfa: 15 grup kartı (Elektrik dahil), yatay taşma yok', hm.cards === 15 && hm.elek && hm.over <= 0, JSON.stringify(hm));
		await b.goto(s1.fee_list + '?mb_sector=lojistik');
		const fl = await b.eval("({ over: document.documentElement.scrollWidth - window.innerWidth, cards: document.querySelectorAll('li.fee-card').length, liman: /Liman/.test(document.body.textContent) })");
		await b.screenshot(path.join(shots, 'fees-lojistik-375.png'), true);
		check('Chrome 375 px Sınav Ücretleri (Lojistik): kart düzeni, liman meslekleri görünür, yatay taşma yok', fl.cards > 0 && fl.liman && fl.over <= 0, JSON.stringify(fl));
		await b.goto(s1.quals['qualification:12UY0061-3/04'].url);
		const qd = await b.eval("({ over: document.documentElement.scrollWidth - window.innerWidth, meta: (document.querySelector('.qual-hero-meta') || {}).textContent || '' })");
		await b.screenshot(path.join(shots, 'mobil-vinc-375.png'), true);
		check('Chrome 375 px Mobil Vinç detayı: iki grup adı kahramanda, yatay taşma yok', /İş Makineleri/.test(qd.meta) && /Lojistik/.test(qd.meta) && qd.over <= 0, JSON.stringify(qd));
		const errs = (Array.isArray(b.consoleErrors) ? b.consoleErrors : []).filter((e) => e.indexOf('/favicon.ico') === -1);
		check('Chrome: konsol hatası yok', !errs || errs.length === 0, JSON.stringify(errs).slice(0, 300));
	} finally {
		await b.close();
	}
	marker('mbfx-https', false);
	marker('mbfx-imp-apply', false);
	marker('mbfx-imp-admin', false);
	marker('mbfx-env-staging', false);
	console.log('\n' + pass + '/' + (pass + fail) + ' grup düzeltme runtime testi geçti.');
	process.exit(fail ? 1 : 0);
})().catch((e) => {
	console.log('FAIL  beklenmeyen hata: ' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
	process.exit(1);
});
