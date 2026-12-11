'use strict';
/**
 * 2026-12-10 meslek belgeleri veri paketi doğrulaması: determinizm, kapalı içerik listesi, her PDF kurtarma kaynağıyla ve manifest
 * SHA-256'sıyla byte-eşit, eklentinin okuduğu yerleşim (documents/ + files/), zip bütünlüğü (ayrı okuyucu), checksum dosyaları,
 * fail-closed (bozuk/eksik PDF, kurtarma klasörü yok), depo içine yazma reddi, ezmeme. Kurtarma klasörü yoksa FAIL (atlanmaz).
 *   node tools/package/test-occupation-documents-package.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const cp = require('child_process');
const { build, PREFIX, DECIDED_ON, MANIFEST_FILE } = require('./build-occupation-documents-package');

const ROOT = path.join(__dirname, '..', '..');
const REC = path.resolve(process.env.MB_DOC_RECOVERY || 'E:/PROJELER/MaviBelge-belge-kurtarma-20261210-200943');
let pass = 0;
let fail = 0;
function check(label, cond, detail) {
	if (cond) {
		pass++;
		console.log('PASS  ' + label);
	} else {
		fail++;
		console.log('FAIL  ' + label + (detail ? '  [' + String(detail).slice(0, 300) + ']' : ''));
	}
}
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');

function readZip(buf) {
	const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
	const count = buf.readUInt16LE(eocd + 10);
	let p = buf.readUInt32LE(eocd + 16);
	const out = [];
	for (let i = 0; i < count; i++) {
		const method = buf.readUInt16LE(p + 10);
		const crc = buf.readUInt32LE(p + 16);
		const csize = buf.readUInt32LE(p + 20);
		const usize = buf.readUInt32LE(p + 24);
		const nlen = buf.readUInt16LE(p + 28);
		const off = buf.readUInt32LE(p + 42);
		const name = buf.slice(p + 46, p + 46 + nlen).toString('utf8');
		const start = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28);
		const body = buf.slice(start, start + csize);
		const data = method === 8 ? zlib.inflateRawSync(body) : body;
		out.push({ name, data, crcOk: (zlib.crc32(data) >>> 0) === crc && data.length === usize });
		p += 46 + nlen;
	}
	return out;
}
function run(env) {
	return cp.spawnSync(process.execPath, [path.join(__dirname, 'build-occupation-documents-package.js'), '--write'], { cwd: ROOT, env: Object.assign({}, process.env, env), encoding: 'utf8' });
}

if (!fs.existsSync(path.join(REC, 'pdf'))) {
	console.log('FAIL  kurtarma klasörü yok (' + REC + '/pdf) — gerçek PDF\'ler olmadan paket doğrulanamaz (atlanmadı)');
	process.exit(1);
}
const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'documents', MANIFEST_FILE), 'utf8'));
const a = build();
const b = build();
check('iki ardışık üretim byte-eşit (zip + iki checksum + manifest)', Object.keys(a.outputs).length === 4 && Object.keys(a.outputs).every((k) => a.outputs[k].equals(b.outputs[k])));
const zip = a.outputs[a.base + '.zip'];
const entries = readZip(zip);
const names = entries.map((e) => e.name);
check('zip bütünlüğü (her giriş CRC + boyut; ayrı okuyucu)', entries.length === man.count + 5 && entries.every((e) => e.crcOk), entries.length);
const fixed = [PREFIX + '/.htaccess', PREFIX + '/documents/files/index.php', PREFIX + '/documents/index.php', PREFIX + '/documents/' + MANIFEST_FILE, PREFIX + '/index.php'];
const expected = fixed.concat(man.records.map((r) => PREFIX + '/documents/files/' + r.file.name)).sort();
check('içerik KAPALI liste: manifest + manifestteki ' + man.count + ' PDF + .htaccess + 3 boş index.php (başka dosya YOK)', JSON.stringify(names) === JSON.stringify(expected), names.filter((n) => !expected.includes(n)).join(','));
check('paketteki manifest depodaki data/documents manifestiyle BYTE-EŞİT', entries.find((e) => e.name.endsWith(MANIFEST_FILE)).data.equals(fs.readFileSync(path.join(ROOT, 'data', 'documents', MANIFEST_FILE))));
check('her PDF: kurtarma klasöründeki özgün dosyayla byte-eşit + manifest boyut/SHA-256 + %PDF- başlığı', man.records.every((r) => {
	const e = entries.find((x) => x.name === PREFIX + '/documents/files/' + r.file.name);
	return e && e.data.equals(fs.readFileSync(path.join(REC, 'pdf', ...r.file.original_uploads_path.split('/')))) && e.data.length === r.file.size && sha256(e.data) === r.file.sha256 && e.data.slice(0, 5).toString('latin1') === '%PDF-';
}));
const recovered = [];
(function walk(d) {
	for (const n of fs.readdirSync(d, { withFileTypes: true })) {
		if (n.isDirectory()) walk(path.join(d, n.name));
		else if (/\.pdf$/i.test(n.name)) recovered.push(n.name);
	}
})(path.join(REC, 'pdf'));
check('kurtarılan ama manifestte olmayan PDF\'ler (' + (recovered.length - man.count) + ') pakete GİRMEDİ (bekletilen/eşleşmeyen/kapsam dışı)', recovered.length > man.count && entries.filter((e) => /\.pdf$/.test(e.name)).length === man.count, recovered.length);
check('kişisel adlı / kapsam dışı belge (tarafsızlık beyanı, KVO, başka kuruluş BP-01) pakette YOK', !names.some((n) => /tarafsizlik|kvo|BP-01/i.test(n)));
const php = fs.readFileSync(path.join(ROOT, 'wp-content', 'plugins', 'mavibelge-core', 'includes', 'import', 'class-import-document-import.php'), 'utf8');
const phpManifest = (/const MANIFEST_FILE\s*=\s*'([^']+)'/.exec(php) || [])[1];
const phpFiles = (/const FILES_DIR\s*=\s*'([^']+)'/.exec(php) || [])[1];
const phpVersion = (/const IMPORT_VERSION\s*=\s*'([^']+)'/.exec(php) || [])[1] || '';
const loader = fs.readFileSync(path.join(ROOT, 'wp-content', 'plugins', 'mavibelge-core', 'includes', 'import', 'class-import-manifest-loader.php'), 'utf8');
check('yerleşim eklentiyle birebir: documents/' + MANIFEST_FILE + ' + documents/files/ (Document_Import::MANIFEST_FILE/FILES_DIR; yükleyici dirname(content)/documents); tarih = IMPORT_VERSION',
	phpManifest === MANIFEST_FILE && phpFiles === 'files' && /\/documents/.test(loader) && phpVersion.indexOf(DECIDED_ON) === 0, JSON.stringify([phpManifest, phpFiles, phpVersion]));
check('.htaccess web erişimini kapatır; index.php yalnız boş PHP', /Require all denied/.test(entries.find((e) => e.name.endsWith('.htaccess')).data.toString()) && entries.filter((e) => e.name.endsWith('index.php')).every((e) => e.data.toString() === '<?php\n// Silence is golden.\n'));
check('dosya adı içerik özetine bağlı (tarih + 8 hex)', /^mavibelge-meslek-belgeleri-\d{8}-[0-9a-f]{8}$/.test(a.base), a.base);
const content = a.outputs[a.base + '-icerik.sha256'].toString().trim().split('\n');
check('zip checksum + içerik checksum listesi doğru (' + entries.length + ' satır)', a.outputs[a.base + '.zip.sha256'].toString() === sha256(zip) + '  ' + a.base + '.zip\n' && content.length === entries.length && content.every((l) => {
	const [h, n] = l.split('  ');
	const e = entries.find((x) => x.name === n);
	return e && sha256(e.data) === h;
}));
const pm = JSON.parse(a.outputs[a.base + '-manifest.json'].toString());
check('içerik manifesti: zip özeti, ' + man.count + ' belge, tür dağılımı, kaynak arşiv SHA', pm.zip_sha256 === sha256(zip) && pm.documents.count === man.count && Object.values(pm.documents.by_type).reduce((x, y) => x + y, 0) === man.count && pm.source_archive.archive_sha256 === man.source.archive_sha256);
check('içerik manifesti PDF içeriği/metni taşımaz (yalnız yol/boyut/özet)', pm.files.every((f) => Object.keys(f).join(',') === 'path,bytes,sha256,source'));
{
	// Fail-closed: tek PDF'i bozulmuş kopya kurtarma klasörü -> çıkış 1, HİÇBİR çıktı yazılmaz.
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mbdocpkg-'));
	const rec2 = path.join(tmp, 'kurtarma');
	for (const r of man.records) {
		const dst = path.join(rec2, 'pdf', ...r.file.original_uploads_path.split('/'));
		fs.mkdirSync(path.dirname(dst), { recursive: true });
		fs.copyFileSync(path.join(REC, 'pdf', ...r.file.original_uploads_path.split('/')), dst);
	}
	const victim = path.join(rec2, 'pdf', ...man.records[3].file.original_uploads_path.split('/'));
	const buf = fs.readFileSync(victim);
	buf[buf.length - 10] ^= 0xff;
	fs.writeFileSync(victim, buf);
	const out1 = path.join(tmp, 'out1');
	let r = run({ MB_DOC_RECOVERY: rec2, MB_PACKAGE_OUT: out1 });
	check('bozuk PDF (1 bayt) -> çıkış 1 "SHA-256 tutmuyor", çıktı dizini HİÇ oluşmadı', r.status === 1 && /SHA-256 tutmuyor/.test(r.stderr) && !fs.existsSync(out1), r.stderr);
	fs.rmSync(victim);
	r = run({ MB_DOC_RECOVERY: rec2, MB_PACKAGE_OUT: out1 });
	check('eksik PDF -> çıkış 1 "PDF yok", çıktı yok', r.status === 1 && /PDF yok/.test(r.stderr) && !fs.existsSync(out1), r.stderr);
	r = run({ MB_DOC_RECOVERY: path.join(tmp, 'olmayan'), MB_PACKAGE_OUT: out1 });
	check('kurtarma klasörü yok -> çıkış 1, çıktı yok', r.status === 1 && !fs.existsSync(out1), r.stderr);
	r = run({ MB_PACKAGE_OUT: path.join(ROOT, 'dist-packages', 'meslek-belgeleri-deneme') });
	check('depo içindeki çıktı dizini REDDEDİLİR (kurtarılan PDF\'ler depoya girmez)', r.status === 1 && /depo içinde/.test(r.stderr) && !fs.existsSync(path.join(ROOT, 'dist-packages', 'meslek-belgeleri-deneme')), r.stderr);
	const out2 = path.join(tmp, 'out2');
	fs.mkdirSync(out2);
	fs.writeFileSync(path.join(out2, a.base + '.zip'), 'farkli-icerik');
	fs.writeFileSync(path.join(out2, 'mavibelge-meslek-belgeleri-20260101-00000000.zip'), 'tarihsel');
	r = run({ MB_PACKAGE_OUT: out2 });
	check('--write aynı adlı FARKLI içerikli dosyayı EZMEZ (çıkış 1), hiçbir yeni dosya yazmaz, tarihsel pakete dokunmaz', r.status === 1 && fs.readFileSync(path.join(out2, a.base + '.zip'), 'utf8') === 'farkli-icerik'
		&& fs.readFileSync(path.join(out2, 'mavibelge-meslek-belgeleri-20260101-00000000.zip'), 'utf8') === 'tarihsel' && fs.readdirSync(out2).length === 2, r.stderr);
	const out3 = path.join(tmp, 'out3');
	r = run({ MB_PACKAGE_OUT: out3 });
	const r2 = run({ MB_PACKAGE_OUT: out3 });
	check('--write temiz dizine 4 dosya yazar; ikinci --write aynı içerikle idempotent (çıkış 0)', r.status === 0 && r2.status === 0 && fs.readdirSync(out3).length === 4 && Object.keys(a.outputs).every((k) => fs.readFileSync(path.join(out3, k)).equals(a.outputs[k])), r.stderr + r2.stderr);
	fs.rmSync(tmp, { recursive: true, force: true });
}
console.log('\n' + pass + '/' + (pass + fail) + ' meslek belgeleri veri paketi testi geçti.');
process.exit(fail ? 1 : 0);
