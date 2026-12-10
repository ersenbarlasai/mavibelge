#!/usr/bin/env node
'use strict';
/**
 * Ücret tarifesi fiyat düzeltme katmanı (2026-12-10) testleri — ağ/WordPress YOK; yalnız depo dosyaları okunur.
 *   node tools/import/test-tariff-price-corrections.js
 * Katmanın fail-closed doğrulayıcısını, üreticinin uygulamasını ve paylaşılan manifest doğrulayıcısının tutar kontrolünü sınar.
 */
const priceLib = require('./lib/tariff-price-corrections');
const { computeAll, SCHEMA_DIR } = require('./build-manifest');
const { validateManifestSet } = require('./lib/validate-manifest-set');

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
	if (ok) {
		pass++;
		process.stdout.write('  ✓ ' + name + '\n');
	} else {
		fail++;
		process.stdout.write('  ✗ ' + name + (detail ? ' — ' + detail : '') + '\n');
	}
}
function clone(v) {
	return JSON.parse(JSON.stringify(v));
}

const PVC_KEY = 'fee:insaat:3:pvc-dograma-montajcisi';
const built = computeAll();
check('üretim hatasız (kaynak + grup katmanı + fiyat katmanı)', built.errors.length === 0, built.errors.slice(0, 3).join('; '));
if (built.errors.length) {
	process.stdout.write('\n' + pass + ' geçti, ' + fail + ' kaldı\n');
	process.exit(1);
}
const sources = built.sources;
const layer = sources.priceCorrections;
const fees = built.files['content/fees.manifest.json'].records;

process.stdout.write('Katman dosyası:\n');
check('sabit yol ve 64-hex LF-normalize özet', layer.repoRelativePath === 'wordpress-site/data/content/tariff-price-corrections.json' && /^[0-9a-f]{64}$/.test(layer.sha256));
check('gerçek katman doğrulayıcıdan hatasız geçer (PDF özetleri dahil)', priceLib.validatePriceCorrections(layer.data, sources).length === 0);
check('tek değişiklik: PVC Doğrama Montajcısı -3, 14.500 → 14.000 TL', layer.data.fee_price_changes.length === 1 && layer.data.fee_price_changes[0].source_key === PVC_KEY && layer.data.fee_price_changes[0].from_amount_try === 14500 && layer.data.fee_price_changes[0].to_amount_try === 14000);
check('özet satır sonundan bağımsız (LF = CRLF)', priceLib.priceCorrectionsDigest('{\n"a":1\n}\n') === priceLib.priceCorrectionsDigest('{\r\n"a":1\r\n}\r\n'));

process.stdout.write('Fail-closed doğrulama (her bozulma reddedilir):\n');
function errorsAfter(mutator, opts) {
	const d = clone(layer.data);
	mutator(d);
	return priceLib.validatePriceCorrections(d, sources, opts || { skipPdfHash: true });
}
const negatives = [
	['bilinmeyen üst alan', (d) => { d.extra = 1; }],
	['bilinmeyen değişiklik alanı', (d) => { d.fee_price_changes[0].sector_slug = 'insaat'; }],
	['eksik değişiklik alanı', (d) => { delete d.fee_price_changes[0].option_label; }],
	['bayat from (kaynak tutarıyla uyuşmuyor)', (d) => { d.fee_price_changes[0].from_amount_try = 14400; }],
	['from = to', (d) => { d.fee_price_changes[0].to_amount_try = 14500; }],
	['tam olmayan to', (d) => { d.fee_price_changes[0].to_amount_try = 14000.5; }],
	['negatif to', (d) => { d.fee_price_changes[0].to_amount_try = -1; }],
	['yanlış seçenek etiketi', (d) => { d.fee_price_changes[0].option_label = 'Fiyat'; }],
	['olmayan seçenek', (d) => { d.fee_price_changes[0].option_index = 3; }],
	['yanlış source_key', (d) => { d.fee_price_changes[0].source_key = 'fee:insaat:3:pvc'; }],
	['yanlış ad', (d) => { d.fee_price_changes[0].profession_name = 'PVC Doğrama'; }],
	['yanlış seviye', (d) => { d.fee_price_changes[0].level = 4; }],
	['yanlış MYK kodu', (d) => { d.fee_price_changes[0].qualification_code = '14UY0195-3/01'; }],
	['yanlış kanıt sayfası', (d) => { d.fee_price_changes[0].evidence.page = 2; }],
	['yanlış gözlem indeksi', (d) => { d.fee_price_changes[0].evidence.observation_index = 81; }],
	['aynı seçenek iki kez', (d) => { d.fee_price_changes.push(clone(d.fee_price_changes[0])); }],
	['yanlış schema_version', (d) => { d.schema_version = '2.0.0'; }],
	['yanlış correction_version biçimi', (d) => { d.correction_version = '2026-12-10'; }],
	['yeni PDF = eski PDF', (d) => { d.evidence.pdf_sha256 = d.evidence.replaces_pdf_sha256; }],
];
negatives.forEach(([name, mut]) => {
	const errs = errorsAfter(mut);
	check(name, errs.length > 0, errs.length ? '' : 'hata üretilmedi');
});
check('yanlış yeni PDF özeti (gerçek dosyayla)', errorsAfter((d) => { d.evidence.pdf_sha256 = '0'.repeat(64); }, {}).length > 0);
check('izinli dizin dışındaki yeni PDF', errorsAfter((d) => { d.evidence.pdf_file = 'tanitim-site/ucret/2026 YENİ MESLEKLİ ÜCRET TARİFESİ.pdf'; d.evidence.pdf_sha256 = d.evidence.replaces_pdf_sha256; }, {}).length > 0);
check('yol kaçışı (..) reddedilir', errorsAfter((d) => { d.evidence.pdf_file = 'wordpress-site/data/sources/ucret/../../../tanitim-site/ucret/x.pdf'; }, {}).length > 0);

process.stdout.write('Üretici ve paylaşılan doğrulayıcı:\n');
const pvc = fees.find((r) => r.source_key === PVC_KEY);
check('PVC manifest kaydı 1.400.000 kuruş (min/maks dahil); kimlik/ad/etiket/grup değişmedi', pvc.price_options.length === 1 && pvc.price_options[0].amount_kurus === 1400000 && pvc.min_amount_kurus === 1400000 && pvc.max_amount_kurus === 1400000 && pvc.price_options[0].label === 'Sınav ücreti' && pvc.sector_slug === 'insaat' && pvc.qualification_code === '14UY0195-3/00' && pvc.source_page === 3);
const others = fees.filter((r) => r.source_key !== PVC_KEY);
check('diğer 102 ücretin her tutarı dondurulmuş kaynağın ×100 değeri', others.length === 102 && others.every((r) => r.price_options.every((o, i) => o.amount_kurus === sources.fees.data[r.source_index].options[i].amount * 100)));
const srcBefore = JSON.stringify(sources.fees.data);
priceLib.applyToOptions(PVC_KEY, sources.fees.data[pvc.source_index].options, priceLib.index(layer.data));
check('uygulayıcı kaynak satırını değiştirmez', JSON.stringify(sources.fees.data) === srcBefore && sources.fees.data[pvc.source_index].options[0].amount === 14500);
function validateWith(mutFiles, mutSources) {
	const files = clone(built.files);
	const src = Object.assign({}, sources, { priceCorrections: clone(sources.priceCorrections) });
	if (mutFiles) mutFiles(files);
	if (mutSources) mutSources(src);
	return validateManifestSet({ sources: src, files: files }, SCHEMA_DIR).errors;
}
check('paylaşılan doğrulayıcı üretilen seti kabul eder', validateWith().length === 0);
check('manifestte eski tutar (14.500) kalırsa reddedilir', validateWith((f) => {
	const r = f['content/fees.manifest.json'].records.find((x) => x.source_key === PVC_KEY);
	r.price_options[0].amount_kurus = 1450000; r.min_amount_kurus = 1450000; r.max_amount_kurus = 1450000;
}).some((e) => /amount_kurus/.test(e)));
check('katmanda olmayan bir tutar değişikliği reddedilir', validateWith((f) => {
	const r = f['content/fees.manifest.json'].records[0];
	r.price_options[0].amount_kurus += 100; r.min_amount_kurus += 100; r.max_amount_kurus += 100;
}).some((e) => /amount_kurus/.test(e)));
check('fiyat katmanı kaynaklardan çıkarılırsa doğrulama durur', validateWith(null, (s) => { delete s.priceCorrections; }).some((e) => /priceCorrections/.test(e)));
check('bayat katman paylaşılan doğrulayıcıda da reddedilir', validateWith(null, (s) => { s.priceCorrections.data.fee_price_changes[0].from_amount_try = 14400; }).some((e) => /bayat/.test(e)));

process.stdout.write('\n' + pass + ' geçti, ' + fail + ' kaldı\n');
process.exit(fail ? 1 : 0);
