#!/usr/bin/env node
'use strict';
/**
 * 2026-12-10 — meslek PDF belgeleri için AYRI, DETERMİNİSTİK veri paketi (DEPLOY DEĞİL: sunucuya bağlantı YOKTUR).
 * Eklenti (0.5.8+) belgeleri `MAVIBELGE_IMPORT_MANIFEST_DIR`'in KARDEŞİ olan `documents/` dizininden okur:
 *   <kurulum>/mavibelge-data/content    (ücret veri paketi; MAVIBELGE_IMPORT_MANIFEST_DIR)
 *   <kurulum>/mavibelge-data/documents  (bu paket)
 *
 *   node tools/package/build-occupation-documents-package.js --write   zip + iki checksum + içerik manifesti yazar
 *   node tools/package/build-occupation-documents-package.js --check   diskteki dosyalar kaynaktan üretilenle BYTE-EŞİT mi
 *
 * Kaynak: depodaki `data/documents/occupation-documents.manifest.json` (yalnız "doğrulandı" eşleşmeli kayıtlar) + DEPO DIŞINDAKİ
 * kurtarma klasörü (`MB_DOC_RECOVERY`, varsayılan E:/PROJELER/MaviBelge-belge-kurtarma-20261210-200943) altındaki
 * `pdf/<özgün uploads yolu>`. Her PDF boyut + SHA-256 + `%PDF-` başlığıyla manifestle doğrulanır; bir tanesi bile tutmazsa
 * HİÇBİR ŞEY yazılmaz (çıkış 1). Kurtarılan ama manifestte olmayan PDF'ler (bekletilen/eşleşmeyen/kişisel) pakete GİRMEZ.
 *
 * Çıktı dizini (`MB_PACKAGE_OUT`, varsayılan <kurtarma klasörü>/paket) DEPO İÇİNDE olamaz: kurtarılan PDF'ler depoya girmez.
 * Dosya adı içeriğe bağlıdır (karar tarihi + içerik özetinin ilk 8 hanesi): farklı içerik ASLA aynı adla yazılmaz, eski paket ezilmez.
 * Zip biçimi build-packages.js ile aynıdır (sıralı girişler, 1980-01-01, 0644, deflate 9).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { buildZip } = require('./build-packages');
const { validate: validateManifest } = require('../documents/lib/occupation-documents-manifest');

const ROOT = path.join(__dirname, '..', '..');
const REPO = path.join(ROOT, '..');
const MANIFEST = path.join(ROOT, 'data', 'documents', 'occupation-documents.manifest.json');
const MANIFEST_FILE = 'occupation-documents.manifest.json';
/** class-import-document-import.php IMPORT_VERSION'ın tarih kısmı (test eşitliği doğrular). */
const DECIDED_ON = '2026-12-10';
const PREFIX = 'mavibelge-data';
const HTACCESS = [
	'# Mavi Belge veri dizini: yalnız PHP (mavibelge-core) okur; web erişimi kapalı.',
	'<IfModule mod_authz_core.c>',
	'\tRequire all denied',
	'</IfModule>',
	'<IfModule !mod_authz_core.c>',
	'\tOrder allow,deny',
	'\tDeny from all',
	'</IfModule>',
	'',
].join('\n');
const SILENCE = '<?php\n// Silence is golden.\n';

function sha256(buf) {
	return crypto.createHash('sha256').update(buf).digest('hex');
}

function recoveryDir() {
	return path.resolve(process.env.MB_DOC_RECOVERY || 'E:/PROJELER/MaviBelge-belge-kurtarma-20261210-200943');
}

function outDir() {
	return process.env.MB_PACKAGE_OUT ? path.resolve(process.env.MB_PACKAGE_OUT) : path.join(recoveryDir(), 'paket');
}

function insideRepo(p) {
	const rel = path.relative(path.resolve(REPO), path.resolve(p));
	return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** @returns {{base, outputs, entries, manifest}}; doğrulama hatasında Error fırlatır (hiçbir şey yazılmaz). */
function build(opts) {
	opts = opts || {};
	const rec = path.resolve(opts.recovery || recoveryDir());
	const manBuf = fs.readFileSync(opts.manifest || MANIFEST);
	const doc = JSON.parse(manBuf.toString('utf8'));
	const content = path.join(ROOT, 'data', 'content');
	const catalog = {
		qualifications: JSON.parse(fs.readFileSync(path.join(content, 'qualifications.manifest.json'), 'utf8')).records,
		fees: JSON.parse(fs.readFileSync(path.join(content, 'fees.manifest.json'), 'utf8')).records,
	};
	const errors = validateManifest(doc, catalog);
	if (errors.length) throw new Error('manifest geçersiz: ' + errors.slice(0, 3).join('; '));
	const pdfRoot = path.join(rec, 'pdf');
	if (!fs.existsSync(pdfRoot)) throw new Error('kurtarma klasörü yok: ' + pdfRoot);
	const realRoot = fs.realpathSync(pdfRoot);
	const pdfs = doc.records.map((r) => {
		const src = path.join(pdfRoot, ...r.file.original_uploads_path.split('/'));
		if (!fs.existsSync(src)) throw new Error('PDF yok: ' + r.file.original_uploads_path);
		const st = fs.lstatSync(src);
		const real = fs.realpathSync(src);
		if (st.isSymbolicLink() || !st.isFile() || !(real === realRoot || real.startsWith(realRoot + path.sep))) throw new Error('güvensiz PDF yolu: ' + r.file.original_uploads_path);
		const data = fs.readFileSync(src);
		if (data.length !== r.file.size) throw new Error('boyut tutmuyor: ' + r.file.name);
		if (sha256(data) !== r.file.sha256) throw new Error('SHA-256 tutmuyor: ' + r.file.name);
		if (data.slice(0, 5).toString('latin1') !== '%PDF-') throw new Error('PDF başlığı yok: ' + r.file.name);
		return { name: PREFIX + '/documents/files/' + r.file.name, data, source: 'kurtarma/pdf/' + r.file.original_uploads_path };
	});
	const contentId = sha256(Buffer.from([sha256(manBuf) + '  ' + MANIFEST_FILE].concat(pdfs.map((e) => sha256(e.data) + '  ' + e.name)).join('\n'))).slice(0, 8);
	const base = 'mavibelge-meslek-belgeleri-' + DECIDED_ON.replace(/-/g, '') + '-' + contentId;
	const entries = [
		{ name: PREFIX + '/.htaccess', data: Buffer.from(HTACCESS) },
		{ name: PREFIX + '/index.php', data: Buffer.from(SILENCE) },
		{ name: PREFIX + '/documents/index.php', data: Buffer.from(SILENCE) },
		{ name: PREFIX + '/documents/files/index.php', data: Buffer.from(SILENCE) },
		{ name: PREFIX + '/documents/' + MANIFEST_FILE, data: manBuf },
		...pdfs.map((e) => ({ name: e.name, data: e.data })),
	].sort((a, b) => (a.name < b.name ? -1 : 1));
	const zip = buildZip(entries);
	const byType = {};
	for (const r of doc.records) byType[r.document_type] = (byType[r.document_type] || 0) + 1;
	const manifest = {
		schema_version: '1.0.0',
		deterministic: true,
		package: base + '.zip',
		zip_sha256: sha256(zip),
		purpose: 'mavibelge-core 0.5.8+ meslek belgeleri aktarımı (Araçlar > İçe Aktarım Dry-Run > 8) çalışma anı verisi; MAVIBELGE_IMPORT_MANIFEST_DIR = <kurulum>/mavibelge-data/content, bu paket = <kurulum>/mavibelge-data/documents',
		source_archive: doc.source,
		documents: { count: doc.count, by_type: byType, total_pdf_bytes: pdfs.reduce((n, e) => n + e.data.length, 0) },
		files: entries.map((e) => {
			const p = pdfs.find((x) => x.name === e.name);
			return { path: e.name, bytes: e.data.length, sha256: sha256(e.data), source: p ? p.source : e.name.endsWith(MANIFEST_FILE) ? 'wordpress-site/data/documents/' + MANIFEST_FILE : 'build-occupation-documents-package.js (sabit)' };
		}),
	};
	const outputs = {};
	outputs[base + '.zip'] = zip;
	outputs[base + '.zip.sha256'] = Buffer.from(sha256(zip) + '  ' + base + '.zip\n');
	outputs[base + '-icerik.sha256'] = Buffer.from(entries.map((e) => sha256(e.data) + '  ' + e.name).join('\n') + '\n');
	outputs[base + '-manifest.json'] = Buffer.from(JSON.stringify(manifest, null, 2) + '\n');
	return { base, outputs, entries, manifest };
}

module.exports = { build, PREFIX, DECIDED_ON, MANIFEST_FILE, insideRepo };

if (require.main === module) {
	const mode = process.argv[2];
	if (mode !== '--write' && mode !== '--check') {
		console.error('Kullanım: --write | --check');
		process.exit(2);
	}
	const out = outDir();
	if (insideRepo(out)) {
		console.error('HATA: çıktı dizini depo içinde (' + out + '); kurtarılan PDF\'ler depoya girmez. MB_PACKAGE_OUT ile depo dışı bir dizin verin.');
		process.exit(1);
	}
	let built;
	try {
		built = build();
	} catch (e) {
		console.error('HATA: ' + e.message + ' — hiçbir dosya yazılmadı.');
		process.exit(1);
	}
	const { outputs } = built;
	if (mode === '--write') {
		for (const [name, buf] of Object.entries(outputs)) {
			const p = path.join(out, name);
			if (fs.existsSync(p) && !fs.readFileSync(p).equals(buf)) {
				console.error('HATA: ' + p + ' farklı içerikle zaten var; ezilmedi.');
				process.exit(1);
			}
		}
		fs.mkdirSync(out, { recursive: true });
		for (const [name, buf] of Object.entries(outputs)) {
			const p = path.join(out, name);
			if (!fs.existsSync(p)) fs.writeFileSync(p, buf, { flag: 'wx' });
			console.log('yazıldı  ' + p + ' (' + buf.length + ' bayt)');
		}
	} else {
		let bad = 0;
		for (const [name, buf] of Object.entries(outputs)) {
			const p = path.join(out, name);
			const same = fs.existsSync(p) && fs.readFileSync(p).equals(buf);
			console.log((same ? 'EŞİT   ' : 'FARKLI ') + p);
			if (!same) bad++;
		}
		process.exit(bad ? 1 : 0);
	}
}
