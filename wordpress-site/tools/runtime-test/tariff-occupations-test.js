#!/usr/bin/env node
'use strict';
/**
 * 2026-12-16 — tarifede olup meslek kaydı olmayan meslekler: GERÇEK WordPress + GERÇEK HTTP (admin-ajax, gerçek çerez/nonce) + Chrome.
 * Başlangıç: tariff-occupations.sh'in kurduğu katalog (83 yeterlilik, 103 ücret yayında; 19 ücret bağlantısız — canlıdaki durum).
 * Çerez/nonce değerleri ekrana basılmaz.
 * Kullanım: node tariff-occupations-test.js <çıktı-dizini> <repo-kökü>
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
const UNLINKED = JSON.parse(fs.readFileSync(path.join(REPO, 'wordpress-site', 'data', 'content', 'fees.manifest.json'), 'utf8')).records.filter((r) => r.qualification_source_key === null);
const N = UNLINKED.length;
const ENERJI = UNLINKED.filter((r) => r.sector_slug === 'enerji').map((r) => r.profession_name).sort();
const ident = (name, level, sector) => [name, String(level), sector].join('|');
const EXPECTED = UNLINKED.map((r) => ident(r.profession_name, r.level, r.sector_slug)).sort();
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
function sh(cmd) {
	return execFileSync('docker', ['exec', WP, 'sh', '-c', cmd], { encoding: 'utf8' });
}
function marker(name, on) {
	sh(on ? `touch /tmp/${name} && chmod 644 /tmp/${name}` : `rm -f /tmp/${name}`);
}
function fx(...a) {
	return execFileSync('docker', ['exec', '-u', 'www-data', '-e', 'MB_FX_MANIFEST=/tmp/mbfx-tariffdata/content', WP, 'wp', '--path=/var/www/html', '--require=/opt/mb-runtime/fixture-env.php', '--user=mbadmin', 'eval-file', '/opt/mb-runtime/tariff-occupations-fixtures.php', ...a], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).trim();
}
const snap = () => JSON.parse(fx('snap'));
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
	let res;
	try {
		res = await fetch(url.indexOf('http') === 0 ? url : BASE + url, { method, headers, body, redirect: 'manual' });
	} catch (e) {
		// `fetch failed` tek başına nedeni söylemez: istek, kod ve ileti günlüğe yazılır (yeniden deneme YOK, test yine düşer).
		const c = e.cause || {};
		throw new Error(`${e.message}: ${method} ${url} :: ${c.code || ''} ${c.message || ''}`);
	}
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
const phrase = (mode, digest) => (mode === 'apply' ? 'MESLEK EKLE ' : 'MESLEK EKLEME GERI AL ') + digest.slice(0, 12);
const withQuery = (url, q) => url + (url.includes('?') ? '&' : '?') + q;

(async () => {
	const setup = JSON.parse(fs.readFileSync(path.join(OUT, 'setup.json'), 'utf8'));
	const s0 = snap();
	const unlinked0 = Object.keys(s0.fees).filter((k) => s0.fees[k] === 0).sort();
	check('kurulum: gerçek katalog (83 yeterlilik + 103 ücret yayında), manifestteki 19 ücret bağlantısız; eklenti 0.5.9',
		setup.ok === true && setup.quals === 83 && setup.fees === 103 && setup.created === 0 && N === 19 && JSON.stringify(unlinked0) === JSON.stringify(UNLINKED.map((r) => r.source_key).sort()) && s0.version === '0.5.9', JSON.stringify([setup, unlinked0.length, s0.version]));

	/* ---------------- 1) SORUN: Enerji sayfası boş ama yardımcı metin + ücret bağlantısı ---------------- */
	const e0 = await req('GET', s0.enerji);
	const feeLink = (e0.body.match(/href="([^"]*mb_sector=enerji[^"]*)"/) || [])[1] || '';
	check('ziyaretçi (önce): Enerji sayfası 200, "eşleşen kayıt yok" + sektörün ücretlerine düğme; geliştirici metni ("Faz 6") YOK',
		e0.status === 200 && /Bu sektörde eşleşen yeterlilik kaydı yok/.test(e0.body) && /Bu sektörün sınav ücretleri/.test(e0.body) && !!feeLink && !/Faz 6/.test(e0.body), feeLink);
	const f0 = await req('GET', feeLink.replace(/&#0?38;|&amp;/g, '&'));
	check('ziyaretçi (önce): düğmenin açtığı ücret sayfası 3 Enerji mesleğini listeler', f0.status === 200 && ENERJI.length === 3 && ENERJI.every((n) => f0.body.includes(n)), f0.status);

	/* ---------------- 2) yönetici sayfası, yetki, nonce ---------------- */
	const page = await req('GET', PAGE, { user: 'mbadmin' });
	const m = page.body.match(/var mbImportApply = (\{[\s\S]*?\});/);
	const cfg = m ? JSON.parse(m[1]) : null;
	check('yönetici sayfası 200; "9) Tarifede olup meslek kaydı olmayan meslekler" bölümü + önizleme düğmesi; yirmi bir action',
		page.status === 200 && /9\) Tarifede olup meslek kaydı olmayan meslekler/.test(page.body) && /id="mb-preview-tariff-occupations"/.test(page.body) && !!cfg && Object.keys(cfg.actions).length === 21, page.status);
	if (!cfg) {
		console.log('\n' + pass + '/' + (pass + fail) + ' tarife meslekleri runtime testi geçti (yapılandırma yok).');
		process.exit(1);
	}
	nonces = cfg.nonces;
	marker('mbfx-https', true);
	marker('mbfx-env-staging', true);
	for (const u of ['mbeditor', 'mbsubscriber']) {
		const x = await ajax('preview_tariff_occupations', {}, u);
		check('yetki: ' + u + ' önizlemesi reddedilir (403, veri yok)', x.status === 403 && !(x.json && x.json.rows), x.status);
	}
	const anon = await req('POST', AJAX, { form: { action: 'mavibelge_import_preview_tariff_occupations', mb_import_nonce: nonces.preview_tariff_occupations } });
	check('yetki: oturumsuz istek veri döndürmez', !(anon.json && anon.json.rows), anon.status);
	const badNonce = await ajax('preview_tariff_occupations', { mb_import_nonce: nonces.apply_tariff_occupations });
	check('nonce: başka action\'ın nonce\'ı ile önizleme reddedilir', badNonce.status === 403 && !(badNonce.json && badNonce.json.rows), badNonce.status);

	/* ---------------- 3) önizleme: SALT OKUNUR ---------------- */
	const sigA = sig();
	const restA = fx('rest');
	const P = (await ajax('preview_tariff_occupations')).json || {};
	check('önizleme SALT OKUNUR: yazı/meta/terim/option/audit imzası DEĞİŞMEDİ', sig() === sigA);
	check('önizleme: 19 satır, 19 hazır, atlanan 0; ad + seviye + sektör manifestle birebir; ifade MESLEK EKLE <ilk 12>; geri alınacak yok',
		P.ok === true && P.summary.total === N && P.summary.ready === N && P.summary.skipped === 0 && JSON.stringify(P.rows.map((r) => ident(r.name, r.level, r.sector_slug)).sort()) === JSON.stringify(EXPECTED) && P.apply_phrase === phrase('apply', P.plan_digest) && P.rollback.available === false, JSON.stringify(P.summary));

	/* ---------------- 4) reddedilen uygulamalar ---------------- */
	let r = await ajax('apply_tariff_occupations', { plan_digest: P.plan_digest, confirm_phrase: P.apply_phrase });
	check('apply sabitleri kapalı -> 403, yazma YOK', r.status === 403 && sig() === sigA, r.status);
	marker('mbfx-imp-apply', true);
	marker('mbfx-imp-admin', true);
	r = await ajax('apply_tariff_occupations', { plan_digest: P.plan_digest, confirm_phrase: 'MESLEK EKLE 000000000000' });
	check('yanlış onay ifadesi -> confirmation_phrase_mismatch, yazma YOK', r.json && r.json.error_code === 'confirmation_phrase_mismatch' && sig() === sigA, r.body.slice(0, 160));
	r = await ajax('apply_tariff_occupations', { plan_digest: 'a'.repeat(64), confirm_phrase: phrase('apply', 'a'.repeat(64)) });
	check('eski/yanlış önizleme özeti -> confirmation_mismatch, yazma YOK', r.json && r.json.error_code === 'confirmation_mismatch' && sig() === sigA, r.body.slice(0, 160));
	r = await ajax('apply_tariff_occupations', { plan_digest: P.plan_digest, confirm_phrase: P.apply_phrase }, 'mbeditor');
	check('editör uygulayamaz (403), yazma YOK', r.status === 403 && sig() === sigA, r.status);
	const inj = JSON.parse(fx('inject'));
	check('hata enjeksiyonu: 2. ücret bağlanamaz -> fee_link_failed; gerçek transaction tamamını geri alır (yeni meslek 0, durum yok, imza aynı)',
		inj.result.ok === false && inj.result.error_code === 'fee_link_failed' && inj.calls === 2 && inj.created === 0 && inj.state === null && sig() === sigA, JSON.stringify(inj));

	/* ---------------- 5) uygula ---------------- */
	r = await ajax('apply_tariff_occupations', { plan_digest: P.plan_digest, confirm_phrase: P.apply_phrase });
	const s1 = snap();
	check('uygula: ok, 19 işlendi; 19 TASLAK meslek; ad/seviye/sektör ücretle birebir; Kayıt Durumu aktif; MYK kodu BOŞ',
		r.json && r.json.ok === true && r.json.processed === N && s1.new.length === N && s1.new.every((q) => q.status === 'draft' && q.record === 'active' && q.myk === '' && q.sectors.length === 1) && JSON.stringify(s1.new.map((q) => ident(q.title, q.level, q.sectors[0])).sort()) === JSON.stringify(EXPECTED), r.body.slice(0, 200));
	const byId = Object.fromEntries(s1.new.map((q) => [q.id, q]));
	check('uygula: 19 ücretin her biri KENDİ mesleğine bağlandı; diğer 84 ücretin bağı aynı',
		UNLINKED.every((f) => { const q = byId[s1.fees[f.source_key]]; return q && ident(q.title, q.level, q.sectors[0]) === ident(f.profession_name, f.level, f.sector_slug); }) && Object.keys(s0.fees).filter((k) => s0.fees[k] !== 0).every((k) => s0.fees[k] === s1.fees[k]));
	check('uygula: bağlantı alanı ve yeni meslekler DIŞINDA hiçbir yazı/meta/terim değişmedi (fiyatlar dahil); audit 1 parça; durum 1 uygulama', fx('rest') === restA && s1.audit.import_tariff_occupations_applied === 1 && s1.applies === 1, JSON.stringify([s1.audit, s1.applies]));

	// Bilinen yan etki (docs §6): veri dosyası bu ücretleri bağlantısız gösterir; diğer bölümler 19 kaydı çakışan/oluşturulmamış sayar ve YAZMAZ.
	const fp = ((await ajax('preview_fee_publish')).json || {}).summary || {};
	const st = (await ajax('preview_stage', { stage: 'all' })).json || {};
	const bd = (st.summary || {}).by_decision || {};
	check('yan etki ölçümü: 3) tüm aşamalar 19 çakışma, create/update 0, uygulanamaz; 6) ücret yayını 84 yayında + 19 "oluşturulmamış", hazır 0; yazma YOK',
		bd.conflict === N && bd.create === 0 && bd.update === 0 && st.eligible === false && fp.published === 103 - N && fp.not_created === N && fp.ready === 0 && fx('rest') === restA, JSON.stringify([bd, fp]));

	/* ---------------- 6) taslak ziyaretçiye görünmez ---------------- */
	marker('mbfx-https', false);
	const e1 = await req('GET', s1.enerji);
	const f1 = await req('GET', withQuery(s1.ucret, 'mb_sector=enerji'));
	const draftUrl = s1.new.find((q) => q.sectors[0] === 'enerji').url;
	const d1 = await req('GET', draftUrl);
	check('ziyaretçi: taslaklar görünmez — Enerji sayfası hâlâ boş, ücret satırında meslek bağlantısı yok, taslak adresi 404',
		e1.status === 200 && /Bu sektörde eşleşen yeterlilik kaydı yok/.test(e1.body) && ENERJI.every((n) => f1.body.includes(n)) && !s1.new.some((q) => f1.body.includes('p=' + q.id)) && d1.status === 404, [e1.status, f1.status, d1.status].join());
	marker('mbfx-https', true);

	/* ---------------- 7) ikinci çalıştırma no-op; yönetici düzenlemesinde geri alma reddi ---------------- */
	const sigB = sig();
	const pv2 = (await ajax('preview_tariff_occupations')).json || {};
	check('ikinci önizleme: bağlantısız ücret 0, uygulama ifadesi YOK, geri alma ifadesi var; yazma YOK', pv2.summary.total === 0 && pv2.apply_phrase === null && pv2.rollback_phrase === phrase('rollback', pv2.rollback.rollback_digest) && sig() === sigB, JSON.stringify(pv2.summary));
	r = await ajax('apply_tariff_occupations', { plan_digest: pv2.plan_digest, confirm_phrase: phrase('apply', pv2.plan_digest) });
	check('ikinci uygulama: ok, 0 işlendi; yazma YOK', r.json && r.json.ok === true && r.json.processed === 0 && sig() === sigB, r.body.slice(0, 160));
	const editId = s1.new[0].id;
	const code = fx('code', String(editId), '99UY0001-3');
	const pv3 = (await ajax('preview_tariff_occupations')).json || {};
	r = await ajax('rollback_tariff_occupations', { rollback_digest: pv3.rollback.rollback_digest, confirm_phrase: phrase('rollback', pv3.rollback.rollback_digest) });
	check('yönetici MYK kodu girdiyse: geri alma ifadesi verilmez, istek changed_since_apply ile reddedilir, meslekler durur', code === '99UY0001-3' && pv3.rollback.blocked === 1 && pv3.rollback_phrase === null && r.json && r.json.error_code === 'changed_since_apply' && snap().new.length === N, r.body.slice(0, 160));
	fx('code', String(editId));

	/* ---------------- 8) geri alma birebir, yeniden uygulama ---------------- */
	const pv4 = (await ajax('preview_tariff_occupations')).json || {};
	r = await ajax('rollback_tariff_occupations', { rollback_digest: pv4.rollback.rollback_digest, confirm_phrase: pv4.rollback_phrase || '' });
	const s2 = snap();
	check('geri alma: ok, 19 işlendi; yeni meslek 0; 103 ücretin bağı eski hâlinde; diğer yazı/meta/terim aynı; durum silindi', r.json && r.json.ok === true && r.json.processed === N && s2.new.length === 0 && JSON.stringify(s2.fees) === JSON.stringify(s0.fees) && fx('rest') === restA && s2.applies === 0 && s2.audit.import_tariff_occupations_rolled_back === 1, r.body.slice(0, 200));
	const pv5 = (await ajax('preview_tariff_occupations')).json || {};
	check('geri alma sonrası önizleme: yeniden 19 hazır, aynı plan özeti', pv5.summary.ready === N && pv5.plan_digest === P.plan_digest, JSON.stringify(pv5.summary));

	/* ---------------- 9) Chrome: önizleme tablosu ve arayüzden uygulama ---------------- */
	const shots = path.join(OUT, 'screenshots');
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
		await b.eval("document.getElementById('mb-preview-tariff-occupations').scrollIntoView(), document.getElementById('mb-preview-tariff-occupations').click(), true");
		let ui = null;
		for (let i = 0; i < 80 && !ui; i++) {
			await new Promise((res) => setTimeout(res, 250));
			ui = await b.eval("(() => { const t = document.querySelector('#mb-tariff-occupations-result table'); return t ? { rows: t.querySelectorAll('tbody tr').length, confirm: getComputedStyle(document.getElementById('mb-tariff-occupations-confirm')).display, rollback: getComputedStyle(document.getElementById('mb-tariff-occupations-rollback')).display, hint: document.getElementById('mb-occupations-apply-phrase-hint').textContent } : null; })()");
		}
		await b.screenshot(path.join(shots, 'admin-tariff-occupations.png'));
		check('Chrome yönetim: önizleme 19 satır çizer, ekleme ifadesi görünür, geri alma alanı gizli', !!ui && ui.rows === N && ui.confirm === 'block' && ui.rollback === 'none' && ui.hint === pv5.apply_phrase, JSON.stringify(ui));
		await b.eval("document.getElementById('mb-occupations-apply-phrase').value = document.getElementById('mb-occupations-apply-phrase-hint').textContent, document.getElementById('mb-start-occupations-apply').click(), true");
		let s3 = null;
		for (let i = 0; i < 40; i++) {
			await new Promise((res) => setTimeout(res, 500));
			s3 = snap();
			if (s3.new.length) break;
		}
		check('Chrome yönetim: ifade yazılıp düğmeye basılınca 19 taslak meslek oluşur', s3.new.length === N && s3.new.every((q) => q.status === 'draft'), s3.new.length);

		/* ---------------- 10) Enerji mesleklerini yayınla -> ziyaretçi ---------------- */
		marker('mbfx-https', false);
		check('yayın: 3 Enerji mesleği MYK kodu olmadan yayınlanabilir (kod isteğe bağlı alan)', fx('publish', 'enerji') === '3');
		const s4 = snap();
		const pub = s4.new.filter((q) => q.status === 'publish');
		const e2 = await req('GET', s4.enerji);
		check('ziyaretçi (sonra, önbellek açık): Enerji sayfası 3 mesleği ve detay bağlantılarını listeler; "kayıt yok" metni gider',
			e2.status === 200 && pub.length === 3 && pub.every((q) => e2.body.includes(q.title) && e2.body.includes(q.url)) && !/Bu sektörde eşleşen yeterlilik kaydı yok/.test(e2.body), pub.map((q) => q.title).join());
		const f2 = await req('GET', withQuery(s4.ucret, 'mb_sector=enerji'));
		check('ziyaretçi (sonra): ücret satırları yeni meslek sayfalarına bağlanır', pub.every((q) => f2.body.includes(q.url)));
		const details = [];
		for (const q of pub) details.push(await req('GET', q.url));
		check('ziyaretçi (sonra): üç meslek sayfası 200, ad başlıkta, kendi ücreti görünür, PHP uyarısı yok', details.every((d, i) => d.status === 200 && d.body.includes(pub[i].title) && /₺|TL/.test(d.body) && !/(Warning|Notice|Fatal error)<\/b>|undefined/i.test(d.body.replace(/<script[\s\S]*?<\/script>/g, ''))), details.map((d) => d.status).join());
		const m2 = await req('GET', withQuery(s4.ucret, 'mb_sector=metal'));
		check('ziyaretçi (sonra): yayınlanmayan sektörlerin taslakları hâlâ bağlantısız', !s4.new.filter((q) => q.status === 'draft').some((q) => m2.body.includes('p=' + q.id)));
		marker('mbfx-https', true);
		const pv6 = (await ajax('preview_tariff_occupations')).json || {};
		check('yayınlanan meslek varken toplu geri alma kapalı (3 değişmiş)', pv6.rollback.blocked === 3 && pv6.rollback_phrase === null, JSON.stringify(pv6.rollback.blocked));
		marker('mbfx-https', false);
		await b.send('Network.clearBrowserCookies');
		for (const [w, h, tag] of [[1366, 900, 'desktop'], [375, 812, '375']]) {
			await b.viewport(w, h);
			await b.goto(s4.enerji);
			const over = await b.eval('document.documentElement.scrollWidth - window.innerWidth');
			await b.screenshot(path.join(shots, 'enerji-' + tag + '.png'), true);
			await b.goto(pub[0].url);
			const over2 = await b.eval('document.documentElement.scrollWidth - window.innerWidth');
			await b.screenshot(path.join(shots, 'meslek-' + tag + '.png'), true);
			check('Chrome ' + w + ' px: Enerji listesi ve meslek sayfası yatay taşmaz', over <= 0 && over2 <= 0, over + '/' + over2);
		}
	} finally {
		await b.close();
	}
	console.log('\n' + pass + '/' + (pass + fail) + ' tarife meslekleri runtime testi geçti.');
	process.exit(fail ? 1 : 0);
})().catch((e) => {
	console.log('FAIL  beklenmeyen hata: ' + (e && e.stack ? e.stack : e));
	process.exit(1);
});
