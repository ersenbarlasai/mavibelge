#!/usr/bin/env node
'use strict';
/**
 * 2026-12-10 — meslek PDF belgeleri: GERÇEK WordPress + GERÇEK HTTP (admin-ajax, gerçek çerez/nonce) + gerçek Chrome testi.
 * Başlangıç: occupation-documents.sh'in kurduğu katalog (83 yeterlilik, 103 ücret yayında), önceden yüklenmiş bir PDF (manifestteki
 * ilk belgeyle aynı içerik) ve bir genel doküman. Çerez/nonce değerleri ekrana basılmaz.
 * Kullanım: node occupation-documents-test.js <çıktı-dizini> <repo-kökü>
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { launch } = require('./lib/cdp.js');

const BASE = 'http://127.0.0.1:18673';
const WP = 'mbruntime6b2-wp-1';
const PAGE = '/wp-admin/tools.php?page=mavibelge-core-import-dry-run';
const AJAX = '/wp-admin/admin-ajax.php';
const OUT = process.argv[2];
const REPO = process.argv[3];
const MAN = JSON.parse(fs.readFileSync(path.join(OUT, 'docdata', 'documents', 'occupation-documents.manifest.json'), 'utf8'));
const QUALS = JSON.parse(fs.readFileSync(path.join(REPO, 'wordpress-site', 'data', 'content', 'qualifications.manifest.json'), 'utf8')).records;
const N = MAN.records.length;
const FIRST = MAN.records[0];
const MV = 'document:12UY0061-3:inceleme-talimati';
const MVREC = MAN.records.find((r) => r.source_key === MV);
const inMan = new Set(MAN.records.flatMap((r) => r.qualification_source_keys));
const OTHER = QUALS.find((q) => !inMan.has(q.source_key)).source_key;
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
function sh(cmd) {
	return execFileSync('docker', ['exec', WP, 'sh', '-c', cmd], { encoding: 'utf8' });
}
function marker(name, on) {
	sh(on ? `touch /tmp/${name} && chmod 644 /tmp/${name}` : `rm -f /tmp/${name}`);
}
function fx(...a) {
	return execFileSync('docker', ['exec', '-u', 'www-data', '-e', 'MB_FX_MANIFEST=/tmp/mbfx-docdata/content', WP, 'wp', '--path=/var/www/html', '--require=/opt/mb-runtime/fixture-env.php', '--user=mbadmin', 'eval-file', '/opt/mb-runtime/occupation-documents-fixtures.php', ...a], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).trim();
}
const fxj = (...a) => JSON.parse(fx(...a));
const snap = () => fxj('snap');
const sig = () => fx('sig');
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
	const buf = Buffer.from(await res.arrayBuffer());
	const t = buf.toString('utf8');
	let json = null;
	try {
		json = JSON.parse(t);
	} catch (e) {
		json = null;
	}
	return { status: res.status, body: t, buf, json, type: res.headers.get('content-type') || '' };
}
let nonces = {};
const ajax = (action, fields, user) => req('POST', AJAX, { user: user || 'mbadmin', form: Object.assign({ action: 'mavibelge_import_' + action, mb_import_nonce: nonces[action] }, fields || {}) });
const phrase = (mode, digest) => (mode === 'apply' ? 'BELGE AKTAR ' : 'BELGE AKTARIM GERI AL ') + digest.slice(0, 12);
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const docData = (rel) => path.join(OUT, 'docdata', 'documents', ...rel.split('/'));
/** doc === null -> ÖZGÜN dosya baytları geri konur (manifest özeti bayta bağlıdır; yeniden serileştirme özeti değiştirir). */
function setManifest(doc) {
	const tmp = doc === null ? path.join(OUT, 'docdata', 'documents', 'occupation-documents.manifest.json') : path.join(OUT, 'manifest-variant.json');
	if (doc !== null) fs.writeFileSync(tmp, JSON.stringify(doc));
	execFileSync('docker', ['cp', tmp, WP + ':/tmp/mbfx-docdata/documents/occupation-documents.manifest.json']);
	sh('chown www-data:www-data /tmp/mbfx-docdata/documents/occupation-documents.manifest.json');
}
/** Yeterlilik sayfasının meslek belgeleri bölümü: kart başlıkları + bağlantılar. */
function docSection(html) {
	const i = html.indexOf('<section class="qual-docs"');
	if (i === -1) return null;
	const seg = html.slice(i, html.indexOf('</section>', i));
	const cards = (seg.match(/<div class="doc-card occupation-doc">[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/g) || []).map((c) => ({
		title: dec((c.match(/<h3 class="occupation-doc-title">([\s\S]*?)<\/h3>/) || [])[1] || ''),
		meta: dec((c.match(/<div class="doc-meta">([\s\S]*?)<\/div>/) || [])[1] || ''),
		scope: dec(((c.match(/<p class="doc-meta occupation-doc-scope">([\s\S]*?)<\/p>/) || [])[1] || '').replace(/\s+/g, ' ').trim()),
		view: (c.match(/<a class="btn btn-primary btn-sm" href="([^"]+)" target="_blank" rel="noopener">/) || [])[1] || null,
		download: (c.match(/<a class="btn btn-secondary btn-sm" href="([^"]+)" download>/) || [])[1] || null,
		srNew: /\(yeni sekmede açılır\)/.test(c),
	}));
	return { heading: /<h2 id="qual-docs-title">Meslek Talimatları ve Belgeler<\/h2>/.test(seg), cards };
}

(async () => {
	const setup = JSON.parse(fs.readFileSync(path.join(OUT, 'setup.json'), 'utf8'));
	check('kurulum: gerçek katalog (83 yeterlilik + 103 ücret yayında), önceden yüklenmiş PDF ilk belgeyle birebir, genel doküman; eklenti 0.5.9',
		setup.ok === true && setup.quals === 83 && setup.fees === 103 && setup.pre_sha === setup.first_sha && setup.manifest_cnt === N && snap().version === '0.5.9', JSON.stringify(setup));
	let urls = fxj('urls', OTHER);

	/* ---------------- 1) yönetici sayfası, yetki, nonce ---------------- */
	const page = await req('GET', PAGE, { user: 'mbadmin' });
	const m = page.body.match(/var mbImportApply = (\{[\s\S]*?\});/);
	const cfg = m ? JSON.parse(m[1]) : null;
	check('yönetici sayfası 200; "8) Meslek belgeleri (PDF)" bölümü + önizleme düğmesi; yirmi bir action + action-özel nonce',
		page.status === 200 && /8\) Meslek belgeleri \(PDF\)/.test(page.body) && /id="mb-preview-document-import"/.test(page.body) && !!cfg && Object.keys(cfg.actions).length === 21 && !!cfg.nonces.preview_document_import && !!cfg.nonces.apply_document_import && !!cfg.nonces.rollback_document_import, page.status);
	if (!cfg) {
		console.log('\n' + pass + '/' + (pass + fail) + ' meslek belgeleri runtime testi geçti (yapılandırma yok).');
		process.exit(1);
	}
	nonces = cfg.nonces;
	marker('mbfx-https', true);
	marker('mbfx-env-staging', true);
	for (const u of ['mbeditor', 'mbsubscriber']) {
		const r = await ajax('preview_document_import', {}, u);
		check('yetki: ' + u + ' belge önizlemesi reddedilir (403, veri yok)', r.status === 403 && !(r.json && r.json.rows), r.status);
	}
	const anon = await req('POST', AJAX, { form: { action: 'mavibelge_import_preview_document_import', mb_import_nonce: nonces.preview_document_import } });
	check('yetki: oturumsuz istek veri döndürmez', !(anon.json && anon.json.rows), anon.status);
	const badNonce = await ajax('preview_document_import', { mb_import_nonce: nonces.apply_document_import });
	check('nonce: başka action\'ın nonce\'ı ile önizleme reddedilir', badNonce.status === 403 && !(badNonce.json && badNonce.json.rows), badNonce.status);

	/* ---------------- 2) önizleme: SALT OKUNUR ---------------- */
	const sigA = sig();
	const pv = await ajax('preview_document_import');
	const P = pv.json || {};
	const rows = Object.fromEntries((P.rows || []).map((r) => [r.source_key, r]));
	check('önizleme SALT OKUNUR: yazı/meta/option/audit/run imzası ve docs dizini DEĞİŞMEDİ', sig() === sigA);
	check('önizleme: ' + N + ' belge hazır, engel 0; 1 belge önceden yüklenmiş medyayı yeniden kullanır',
		pv.status === 200 && P.ok === true && P.summary.total === N && P.summary.ready === N && P.summary.blocked === 0 && P.summary.reuse_attachments === 1 && rows[FIRST.source_key].attachment_action === 'reuse' && rows[FIRST.source_key].attachment_id === setup.pre_att, JSON.stringify(P.summary));
	check('önizleme satırı: başlık, tür, no, sürüm, dosya adı/boyut/kısa özet, gerçek yeterlilik kaydı (kimlik + ad)',
		rows[FIRST.source_key].title === FIRST.title && rows[FIRST.source_key].document_number === FIRST.document_number && rows[FIRST.source_key].file_name === FIRST.file.name && rows[FIRST.source_key].file_size === FIRST.file.size
		&& rows[FIRST.source_key].file_hash === FIRST.file.sha256.slice(0, 12) && rows[FIRST.source_key].qualifications.length === 1 && rows[FIRST.source_key].qualifications[0].id === urls.first_qual_id, JSON.stringify(rows[FIRST.source_key]));
	check('önizleme: Mobil Vinç talimatı kapsam notu + YALNIZ bir kapsam tarifesi (MHC)', rows[MV] && rows[MV].scope_note === 'MHC, Sahil ve Gemi Vinci' && rows[MV].fee_ids.length === 1, JSON.stringify(rows[MV]));
	check('önizleme: onay ifadesi BELGE AKTAR <ilk 12>; geri alınacak aktarım yok', P.apply_phrase === phrase('apply', P.plan_digest) && P.rollback.available === false);

	/* ---------------- 3) engelli paket: PDF olmayan dosya + olmayan yeterlilik ---------------- */
	const bad = JSON.parse(JSON.stringify(MAN));
	const fake = Buffer.from('GIF89a' + 'x'.repeat(100));
	fs.writeFileSync(path.join(OUT, 'sahte.pdf'), fake);
	execFileSync('docker', ['cp', path.join(OUT, 'sahte.pdf'), WP + ':/tmp/mbfx-docdata/documents/files/SAHTE-BELGE.pdf']);
	bad.records[1].file = Object.assign({}, bad.records[1].file, { name: 'SAHTE-BELGE.pdf', sha256: sha(fake), size: fake.length });
	bad.records[2].qualification_source_keys = ['qualification:99UY9999-3/01'];
	bad.records[2].source_key = 'document:99UY9999-3:' + bad.records[2].document_type.replace(/_/g, '-');
	setManifest(bad);
	const pvBad = (await ajax('preview_document_import')).json || {};
	const badRows = Object.fromEntries((pvBad.rows || []).map((r) => [r.source_key, r]));
	check('engelli paket: uzantısı .pdf ama içeriği PDF olmayan dosya file_invalid; katalogda olmayan yeterlilik qualification_missing; uygulama ifadesi verilmez',
		badRows[bad.records[1].source_key].status === 'file_invalid' && badRows[bad.records[2].source_key].status === 'qualification_missing' && pvBad.summary.blocked === 2 && pvBad.apply_phrase === null, JSON.stringify(pvBad.summary));
	marker('mbfx-imp-apply', true);
	marker('mbfx-imp-admin', true);
	let r = await ajax('apply_document_import', { plan_digest: pvBad.plan_digest, confirm_phrase: phrase('apply', pvBad.plan_digest) });
	check('engelli paket uygulanamaz (blocked_rows), hiçbir şey yazılmaz (hepsi ya da hiçbiri)', r.json && r.json.ok === false && r.json.error_code === 'blocked_rows' && sig() === sigA, r.body.slice(0, 200));
	setManifest(null);
	sh('rm -f /tmp/mbfx-docdata/documents/files/SAHTE-BELGE.pdf');

	/* ---------------- 4) reddedilen uygulamalar ---------------- */
	marker('mbfx-imp-apply', false);
	marker('mbfx-imp-admin', false);
	r = await ajax('apply_document_import', { plan_digest: P.plan_digest, confirm_phrase: P.apply_phrase });
	check('apply sabitleri kapalı -> 403, yazma YOK', r.status === 403 && sig() === sigA, r.status);
	marker('mbfx-imp-apply', true);
	marker('mbfx-imp-admin', true);
	r = await ajax('apply_document_import', { plan_digest: P.plan_digest, confirm_phrase: 'BELGE AKTAR 000000000000' });
	check('yanlış onay ifadesi -> confirmation_phrase_mismatch, yazma YOK', r.json && r.json.error_code === 'confirmation_phrase_mismatch' && sig() === sigA, r.body.slice(0, 160));
	r = await ajax('apply_document_import', { plan_digest: 'a'.repeat(64), confirm_phrase: phrase('apply', 'a'.repeat(64)) });
	check('eski/yanlış önizleme özeti -> confirmation_mismatch, yazma YOK', r.json && r.json.error_code === 'confirmation_mismatch' && sig() === sigA, r.body.slice(0, 160));
	r = await ajax('apply_document_import', { plan_digest: P.plan_digest, confirm_phrase: P.apply_phrase }, 'mbeditor');
	check('editör uygulayamaz (403), yazma YOK', r.status === 403 && sig() === sigA, r.status);

	/* ---------------- 5) hata enjeksiyonu: 3. doküman yazımı başarısız (gerçek uploads + transaction) ---------------- */
	const inj = fxj('inject');
	check('hata enjeksiyonu: 3. doküman yazılamaz -> document_insert_failed; doküman/ek sayısı ve docs dizini ÖNCEKİYLE AYNI (kopyalanan 2 PDF telafi edildi), durum yok',
		inj.result.ok === false && inj.result.error_code === 'document_insert_failed' && inj.calls === 3 && JSON.stringify(inj.before) === JSON.stringify(inj.after) && inj.state === null && sig() === sigA, JSON.stringify(inj));

	/* ---------------- 6) uygula ---------------- */
	r = await ajax('apply_document_import', { plan_digest: P.plan_digest, confirm_phrase: P.apply_phrase });
	const s1 = snap();
	const imported = Object.fromEntries(Object.entries(s1.docs).filter(([k]) => k.indexOf('document:') === 0));
	const recBy = Object.fromEntries(MAN.records.map((x) => [x.source_key, x]));
	check('uygula: ok, ' + N + ' işlendi; ' + N + ' TASLAK doküman (Kayıt Durumu aktif)', r.json && r.json.ok === true && r.json.processed === N && Object.keys(imported).length === N && Object.values(imported).every((d) => d.status === 'draft' && d.record === 'active'), r.body.slice(0, 200));
	check('uygula: her doküman manifestle birebir — başlık, tür, no, sürüm, kapsam, yeterlilik kaynak anahtarı, tarifeler, ek PDF\'inin SHA-256\'sı',
		Object.entries(imported).every(([k, d]) => {
			const x = recBy[k];
			return x && d.title === x.title && d.type === x.document_type && d.number === x.document_number && d.version === x.version && d.scope === x.scope_note && JSON.stringify(d.quals) === JSON.stringify(x.qualification_source_keys)
				&& JSON.stringify(d.fees) === JSON.stringify(x.fee_source_keys) && d.att_mime === 'application/pdf' && d.att_sha === x.file.sha256 && d.sha === x.file.sha256;
		}));
	check('uygula: önceden yüklenmiş PDF YENİDEN KULLANILDI; ' + (N - 1) + ' yeni ek docs dizininde (+önceki 2 dosya)', imported[FIRST.source_key].att === setup.pre_att && s1.docs_dir_files === (N - 1) + 2, JSON.stringify([imported[FIRST.source_key].att, s1.docs_dir_files]));
	check('uygula: genel doküman değişmedi; durum 1 uygulama; audit import_documents_applied ' + Math.ceil(N / 20) + ' parça (MAX_BATCH_SIZE 20)', s1.docs['id:' + setup.general_doc].status === 'publish' && s1.state_applies === 1 && s1.audit.import_documents_applied === Math.ceil(N / 20), JSON.stringify([s1.docs['id:' + setup.general_doc], s1.state_applies, s1.audit]));

	/* ---------------- 7) ikinci çalıştırma: no-op ---------------- */
	const sigB = sig();
	const pv2 = (await ajax('preview_document_import')).json || {};
	check('ikinci önizleme: ' + N + ' "zaten aktarılmış", uygulanacak 0, uygulama ifadesi YOK; geri alma ifadesi var', pv2.summary.applied === N && pv2.summary.ready === 0 && pv2.apply_phrase === null && !!pv2.rollback_phrase && sig() === sigB, JSON.stringify(pv2.summary));
	r = await ajax('apply_document_import', { plan_digest: pv2.plan_digest, confirm_phrase: phrase('apply', pv2.plan_digest) });
	check('ikinci uygulama: ok, 0 işlendi; yeni doküman/ek/dosya YOK (SHA-256 ile tekrar yok)', r.json && r.json.ok === true && r.json.processed === 0 && sig() === sigB, r.body.slice(0, 160));

	/* ---------------- 8) yönetici düzenlemesi korunur; geri alma reddi ---------------- */
	const editKey = MAN.records[5].source_key;
	fx('edit', editKey);
	const pv3 = (await ajax('preview_document_import')).json || {};
	check('yönetici düzenlemesi: belge yine "zaten aktarılmış"; geri alma görünümünde 1 değişmiş, geri alma ifadesi verilmez', pv3.summary.applied === N && pv3.rollback.blocked === 1 && pv3.rollback_phrase === null, JSON.stringify([pv3.summary, pv3.rollback.blocked]));
	r = await ajax('rollback_document_import', { rollback_digest: pv3.rollback.rollback_digest, confirm_phrase: phrase('rollback', pv3.rollback.rollback_digest) });
	check('değişmiş belge varken geri alma reddedilir (changed_since_apply); hiçbir şey silinmez', r.json && r.json.ok === false && r.json.error_code === 'changed_since_apply' && Object.keys(snap().docs).length === N + 1, r.body.slice(0, 160));
	const s3 = snap();
	check('yeniden aktarım yönetici düzenlemesini EZMEDİ', s3.docs[editKey].version.indexOf('yönetici düzeltmesi') !== -1);
	fx('unedit', editKey);

	/* ---------------- 9) yeni PDF sürümü: üzerine yazılmaz ---------------- */
	const v2 = JSON.parse(JSON.stringify(MAN));
	const newBody = Buffer.concat([fs.readFileSync(docData('files/' + MAN.records[7].file.name)), Buffer.from('\n% yeni sürüm testi\n')]);
	fs.writeFileSync(path.join(OUT, 'yeni-surum.pdf'), newBody);
	execFileSync('docker', ['cp', path.join(OUT, 'yeni-surum.pdf'), WP + ':/tmp/mbfx-docdata/documents/files/YENI-SURUM.pdf']);
	v2.records[7].file = Object.assign({}, v2.records[7].file, { name: 'YENI-SURUM.pdf', sha256: sha(newBody), size: newBody.length });
	setManifest(v2);
	const sigC = sig();
	const pv4 = (await ajax('preview_document_import')).json || {};
	const row4 = (pv4.rows || []).find((x) => x.source_key === v2.records[7].source_key);
	r = await ajax('apply_document_import', { plan_digest: pv4.plan_digest, confirm_phrase: phrase('apply', pv4.plan_digest) });
	check('yeni sürüm (aynı belge, farklı PDF): new_version_pending, engel değil; uygulama 0 işler; mevcut doküman ve eki DEĞİŞMEZ',
		row4 && row4.status === 'new_version_pending' && pv4.summary.blocked === 0 && pv4.summary.skipped === 1 && r.json && r.json.processed === 0 && sig() === sigC, JSON.stringify([row4 && row4.status, pv4.summary]));
	setManifest(null);
	sh('rm -f /tmp/mbfx-docdata/documents/files/YENI-SURUM.pdf');

	/* ---------------- 10) meta kutusu korumaları (gerçek nonce + yetki, save_post) ---------------- */
	const ms = fxj('metasave', MAN.records[3].source_key);
	check('meta kutusu: meslek belgesine PDF olmayan ek kaydedilmez (önceki ek + tür korunur)', JSON.stringify(ms.png) === JSON.stringify(ms.before), JSON.stringify(ms.png));
	check('meta kutusu: listede geçersiz yeterlilik kimliği varsa ilişki HİÇ değişmez (katı)', JSON.stringify(ms.bad_qual) === JSON.stringify(ms.before), JSON.stringify(ms.bad_qual));
	check('meta kutusu: seçili yeterliliğe bağlı olmayan tarife kaydedilmez (yeterlilik + tarife önceki değerde)', JSON.stringify(ms.fee) === JSON.stringify(ms.before), JSON.stringify(ms.fee));
	check('meta kutusu: yetkisiz kullanıcı ve geçersiz nonce hiçbir alanı değiştirmez', JSON.stringify(ms.subscriber) === JSON.stringify(ms.before) && JSON.stringify(ms.nonce) === JSON.stringify(ms.before));
	check('meta kutusu: yeni PDF seçimi yeni ek olarak kaydedilir; ÖNCEKİ ek ve dosyası silinmez', ms.new_version[0] === ms.new_att && ms.old_still === true && JSON.stringify(ms.final) === JSON.stringify(ms.before), JSON.stringify([ms.new_version, ms.old_still]));

	/* ---------------- 11) yönetim ekranları (HTTP) ---------------- */
	urls = fxj('urls', OTHER); // belge düzenleme bağlantısı ancak aktarımdan sonra vardır
	check('aktarılan ilk belgenin düzenleme bağlantısı çözülür', /post\.php\?post=\d+&action=edit$/.test(urls.first_doc_edit), urls.first_doc_edit);
	marker('mbfx-https', false);
	const ed = await req('GET', urls.first_doc_edit, { user: 'mbadmin' });
	fs.writeFileSync(path.join(OUT, 'doc-edit.html'), ed.body);
	check('doküman düzenleme: medya kitaplığından seç/yükle düğmesi, ek özeti (dosya adı/boyut), tür seçimi, aranabilir çoklu yeterlilik seçimi (ad + kod + seviye), tarife seçimi',
		ed.status === 200 && /mavibelge-core-media-pick/.test(ed.body) && /name="_mb_document_type"/.test(ed.body) && /name="_mb_related_qualification_ids\[\]"[^>]*multiple/.test(ed.body) && /name="_mb_related_fee_ids\[\]"/.test(ed.body)
		&& new RegExp(FIRST.qualification_source_keys[0].split(':')[1].split('/')[0].replace(/[-/]/g, '.')).test(ed.body) && /Seviye/.test(ed.body), ed.status);
	const qe = await req('GET', urls.qual_edit, { user: 'mbadmin' });
	check('yeterlilik düzenleme: "Bağlı Meslek Belgeleri (PDF)" kutusu belgeyi ve görünmeme nedenini (yayında değil) listeler', qe.status === 200 && /Bağlı Meslek Belgeleri \(PDF\)/.test(qe.body) && dec(qe.body).indexOf(FIRST.title) !== -1 && /yayında değil/i.test(dec(qe.body)), qe.status);

	/* ---------------- 12) geri alma ve yeniden uygulama ---------------- */
	marker('mbfx-https', true);
	const pv5 = (await ajax('preview_document_import')).json || {};
	r = await ajax('rollback_document_import', { rollback_digest: pv5.rollback.rollback_digest, confirm_phrase: pv5.rollback_phrase });
	const s5 = snap();
	check('geri alma: ok, ' + N + ' doküman silindi; bu aktarımın oluşturduğu ' + (N - 1) + ' ek + dosyası silindi; ÖNCEDEN VAR OLAN ek/dosya ve genel doküman KORUNDU',
		r.json && r.json.ok === true && r.json.processed === N && Object.keys(s5.docs).length === 1 && !!s5.docs['id:' + setup.general_doc] && s5.docs_dir_files === 2 && s5.state_applies === 0 && s5.audit.import_documents_rolled_back === Math.ceil(N / 20),
		JSON.stringify([r.body.slice(0, 120), Object.keys(s5.docs).length, s5.docs_dir_files, s5.state_applies]));
	const pv6 = (await ajax('preview_document_import')).json || {};
	r = await ajax('apply_document_import', { plan_digest: pv6.plan_digest, confirm_phrase: pv6.apply_phrase });
	check('yeniden uygulama: ok, ' + N + ' (önceden yüklenmiş PDF yine yeniden kullanıldı)', r.json && r.json.ok === true && r.json.processed === N && pv6.summary.reuse_attachments === 1, r.body.slice(0, 160));

	/* ---------------- 13) ziyaretçi (önbellek açık) ---------------- */
	marker('mbfx-https', false);
	let q1 = await req('GET', urls.first_qual);
	check('ziyaretçi: TASLAK belgeler görünmez — bölüm yok, PDF bağlantısı yok', q1.status === 200 && docSection(q1.body) === null && q1.body.indexOf(FIRST.file.name) === -1, q1.status);
	fx('publish', FIRST.source_key, MV);
	q1 = await req('GET', urls.first_qual);
	const sec1 = docSection(q1.body);
	const c1 = sec1 && sec1.cards[0];
	check('ziyaretçi: yayınlanan belge "Meslek Talimatları ve Belgeler" bölümünde (önbellek geçersizleşti) — başlık, tür, no, revizyon, PDF boyutu',
		!!sec1 && sec1.heading && sec1.cards.length === 1 && c1.title === FIRST.title && c1.meta.indexOf('İnceleme Formu') !== -1 && c1.meta.indexOf('No: ' + FIRST.document_number) !== -1 && (FIRST.version === '' || c1.meta.indexOf('Revizyon: ' + FIRST.version) !== -1) && /PDF\s/.test(c1.meta), JSON.stringify(sec1));
	check('ziyaretçi: "PDF Görüntüle" yeni sekme (+ ekran okuyucu bilgisi) ve "İndir" (download) aynı gerçek PDF\'e', c1 && c1.view && c1.view === c1.download && c1.srNew && /\.pdf$/.test(c1.view), JSON.stringify(c1));
	const pdf = c1 && c1.view ? await req('GET', c1.view) : { status: 0, buf: Buffer.alloc(0), type: '' };
	check('ziyaretçi: PDF bağlantısı 200, application/pdf, içerik kurtarılan dosyayla birebir (SHA-256); PDF HTML\'e dönüştürülmedi', pdf.status === 200 && /application\/pdf/.test(pdf.type) && sha(pdf.buf) === FIRST.file.sha256, pdf.status + ' ' + pdf.type);
	const mvp = await req('GET', urls.mobil_vinc);
	const mvs = docSection(mvp.body);
	check('ziyaretçi: Mobil Vinç sayfasında MHC/Gemi/Sahil talimatı "Kapsam: yalnız MHC, Sahil ve Gemi Vinci" + geçerli tarife adıyla',
		!!mvs && mvs.cards.length === 1 && mvs.cards[0].title === MVREC.title && /Kapsam: yalnız MHC, Sahil ve Gemi Vinci/.test(mvs.cards[0].scope) && /Geçerli tarife:/.test(mvs.cards[0].scope), JSON.stringify(mvs));
	const op = await req('GET', urls.other_qual);
	check('ziyaretçi: belgesi olmayan başka meslekte bölüm yok ve yayımlanan belgeler GÖRÜNMEZ (yanlış meslek yok)', op.status === 200 && docSection(op.body) === null && op.body.indexOf(MVREC.file.name) === -1 && op.body.indexOf(FIRST.file.name) === -1, op.status);
	check('ziyaretçi: genel (meslek belgesi olmayan) doküman meslek belgeleri bölümünde yok', dec(q1.body).indexOf('TEST Genel Kurumsal Doküman') === -1 || sec1.cards.every((c) => c.title !== 'TEST Genel Kurumsal Doküman'));
	fx('set', FIRST.source_key, '_mb_record_status', 'passive');
	q1 = await req('GET', urls.first_qual);
	check('ziyaretçi: PASİF belge gizlenir (önbellek geçersizleşti), bağlantı kalmaz', docSection(q1.body) === null && q1.body.indexOf(FIRST.file.name) === -1);
	fx('set', FIRST.source_key, '_mb_record_status', 'active');
	fx('set', FIRST.source_key, '_mb_valid_until', '2020-01-01');
	q1 = await req('GET', urls.first_qual);
	check('ziyaretçi: SÜRESİ DOLMUŞ belge gizlenir', docSection(q1.body) === null);
	fx('set', FIRST.source_key, '_mb_valid_until', '');
	q1 = await req('GET', urls.first_qual);
	check('ziyaretçi: geçerlilik tarihi kaldırılınca belge yeniden görünür', !!docSection(q1.body) && docSection(q1.body).cards.length === 1);
	fx('hidefile', FIRST.source_key);
	q1 = await req('GET', urls.first_qual);
	check('ziyaretçi: PDF dosyası diskte yoksa kart ve bağlantı GÖSTERİLMEZ (kırık bağlantı yok)', docSection(q1.body) === null && q1.body.indexOf('onceden-yuklenmis-belge.pdf') === -1);
	fx('showfile', FIRST.source_key);
	const arch = await req('GET', urls.doc_archive);
	check('Doküman Merkezi: aynı kurallar — yayımlanan meslek belgesi listede, taslak belgeler yok', arch.status === 200 && dec(arch.body).indexOf(MVREC.title) !== -1 && dec(arch.body).indexOf(MAN.records[10].title) === -1, arch.status);

	/* ---------------- 14) geri alma: yayınlanan belgeler korunur ---------------- */
	marker('mbfx-https', true);
	const pv7 = (await ajax('preview_document_import')).json || {};
	check('yayınlanan (yönetici adımı) belgeler değişmiş sayılır: geri alma görünümü 2 değişmiş, geri alma ifadesi yok', pv7.rollback.blocked === 2 && pv7.rollback_phrase === null, JSON.stringify(pv7.rollback && pv7.rollback.blocked));

	/* ---------------- 15) gerçek Chrome: yönetim + ziyaretçi (masaüstü, 375 px, klavye) ---------------- */
	urls = fxj('urls', OTHER); // yeniden uygulama yeni kimlikler verdi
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
		await b.eval("document.getElementById('mb-preview-document-import').scrollIntoView(), document.getElementById('mb-preview-document-import').click(), true");
		let ui = null;
		for (let i = 0; i < 80; i++) {
			await new Promise((res) => setTimeout(res, 250));
			ui = await b.eval("(() => { const box = document.getElementById('mb-document-import-result'); const t = box && box.querySelector('table'); return t ? { rows: t.querySelectorAll('tbody tr').length, head: Array.from(t.querySelectorAll('th')).map(h => h.textContent), rb: getComputedStyle(document.getElementById('mb-document-rollback-confirm')).display } : null; })()");
			if (ui) break;
		}
		await b.screenshot(path.join(shots, 'admin-document-import-desktop.png'));
		check('Chrome yönetim: önizleme düğmesi ' + N + ' satırlık tablo çizer (belge, tür/no/sürüm, PDF, yeterlilik, kapsam, medya, durum)', !!ui && ui.rows === N && ['Belge', 'İlgili yeterlilik', 'Kapsam', 'Medya', 'Durum'].every((h) => ui.head.includes(h)), JSON.stringify(ui));
		marker('mbfx-https', false);
		await b.goto(urls.first_doc_edit);
		const edUi = await b.eval("(() => { const btn = document.querySelector('.mavibelge-core-media-pick'); const sel = document.querySelector('select[name=\"_mb_related_qualification_ids[]\"]'); return { btn: !!btn && !btn.hidden && getComputedStyle(btn).display !== 'none', media: typeof wp !== 'undefined' && !!wp.media, multi: !!sel && sel.multiple, opts: sel ? sel.options.length : 0, selected: sel ? sel.selectedOptions.length : 0 }; })()");
		await b.screenshot(path.join(shots, 'admin-document-edit-desktop.png'));
		check('Chrome doküman düzenleme: medya seçici etkin (wp.media), çoklu yeterlilik seçimi 83 seçenek, 1 seçili', edUi.btn && edUi.media && edUi.multi && edUi.opts === 83 && edUi.selected === 1, JSON.stringify(edUi));
		await b.send('Network.clearBrowserCookies');
		await b.goto(urls.mobil_vinc);
		const d = await b.eval("(() => { const s = document.querySelector('section.qual-docs'); const a = s && s.querySelector('a.btn-primary'); const r = a && a.getBoundingClientRect(); return { sec: !!s, over: document.documentElement.scrollWidth - window.innerWidth, h: r ? Math.round(r.height) : 0, target: a && a.target }; })()");
		await b.screenshot(path.join(shots, 'mobil-vinc-docs-desktop.png'), true);
		check('Chrome masaüstü: Mobil Vinç meslek belgeleri bölümü görünür, düğme ≥44 px, yeni sekme hedefi, yatay taşma yok', d.sec && d.h >= 44 && d.target === '_blank' && d.over <= 0, JSON.stringify(d));
		await b.viewport(375, 812);
		await b.goto(urls.mobil_vinc);
		const mob = await b.eval("(() => { const s = document.querySelector('section.qual-docs'); const btns = s ? Array.from(s.querySelectorAll('.occupation-doc-actions a')).map(a => { const r = a.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right) }; }) : []; return { over: document.documentElement.scrollWidth - window.innerWidth, btns }; })()");
		await b.eval("document.querySelector('section.qual-docs').scrollIntoView(), true");
		await b.screenshot(path.join(shots, 'mobil-vinc-docs-375.png'), true);
		check('Chrome 375 px: iki düğme ekran içinde, her biri ≥44 px yükseklik, yatay taşma yok', mob.over <= 0 && mob.btns.length === 2 && mob.btns.every((x) => x.h >= 44 && x.right <= 375), JSON.stringify(mob));
		// Klavye: Tab ile "PDF Görüntüle" bağlantısına ulaşılır ve odak görünür.
		await b.eval('document.activeElement && document.activeElement.blur(), window.scrollTo(0, 0), true');
		let kb = null;
		for (let i = 0; i < 120; i++) {
			await b.key('Tab', 'Tab', 9);
			kb = await b.eval("(() => { const a = document.activeElement; if (!a || !a.closest || !a.closest('section.qual-docs')) return null; const cs = getComputedStyle(a); return { text: a.textContent.replace(/\\s+/g, ' ').trim(), outline: cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0, shadow: cs.boxShadow !== 'none' }; })()");
			if (kb) break;
		}
		await b.screenshot(path.join(shots, 'mobil-vinc-docs-375-focus.png'), true);
		check('Chrome klavye: Tab ile meslek belgesi bağlantısına ulaşılır; odak göstergesi görünür', !!kb && /PDF Görüntüle/.test(kb.text) && (kb.outline || kb.shadow), JSON.stringify(kb));
		const errs = (Array.isArray(b.consoleErrors) ? b.consoleErrors : []).filter((e) => e.indexOf('/favicon.ico') === -1);
		check('Chrome: konsol hatası yok', errs.length === 0, JSON.stringify(errs).slice(0, 300));
	} finally {
		await b.close();
	}
	marker('mbfx-https', false);
	marker('mbfx-imp-apply', false);
	marker('mbfx-imp-admin', false);
	marker('mbfx-env-staging', false);
	console.log('\n' + pass + '/' + (pass + fail) + ' meslek belgeleri runtime testi geçti.');
	process.exit(fail ? 1 : 0);
})().catch((e) => {
	console.log('FAIL  beklenmeyen hata: ' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
	process.exit(1);
});
