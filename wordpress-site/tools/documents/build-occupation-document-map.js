#!/usr/bin/env node
'use strict';
/**
 * Kurtarma dizinindeki kanıtlardan (envanter + eski bağlantı + içerik analizi) meslek → PDF eşleme tablosunu ve
 * aktarım manifestini üretir. Kurtarma dizini depo DIŞINDADIR; PDF'ler depoya kopyalanmaz.
 *
 *   node tools/documents/build-occupation-document-map.js --recovery <dizin> --analysis <analiz.json> [--write|--check]
 *
 * Çıktılar (yalnız kamuya açık alanlar; kişi adı/aday verisi YOK):
 *   raporlar/meslek-pdf-kurtarma/eslestirme-tablosu.csv | .md
 *   wordpress-site/data/documents/occupation-documents.manifest.json  (yalnız `aday` kararlı belgeler)
 */
const fs = require('fs');
const path = require('path');
const map = require('./lib/occupation-map');
const manifestLib = require('./lib/occupation-documents-manifest');

const REPO = path.resolve(__dirname, '..', '..', '..');
const WP = path.join(REPO, 'wordpress-site');
const OUT_CSV = path.join(REPO, 'raporlar', 'meslek-pdf-kurtarma', 'eslestirme-tablosu.csv');
const OUT_MD = path.join(REPO, 'raporlar', 'meslek-pdf-kurtarma', 'eslestirme-tablosu.md');
const OUT_MANIFEST = path.join(WP, 'data', 'documents', 'occupation-documents.manifest.json');

function arg(name) {
	const i = process.argv.indexOf(name);
	return i > -1 ? process.argv[i + 1] : undefined;
}

function csvCell(v) {
	const s = v === null || v === undefined ? '' : Array.isArray(v) ? v.join(' ; ') : String(v);
	return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function mdCell(v) {
	return String(v === null || v === undefined ? '' : v).replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

const CONF_LABEL = { dogrulandi: 'doğrulandı', inceleme_gerekli: 'inceleme gerekli', eslesmedi: 'eşleşmedi' };
const CURRENCY_LABEL = { guncel_bagli: 'eski sitede güncel bağlı', yerine_yenisi_konmus: 'yerine yenisi konmuş', bagli_degil: 'bağlı değil' };

function build(recovery, analysisName) {
	const inv = JSON.parse(fs.readFileSync(path.join(recovery, 'kurtarma-envanteri.json'), 'utf8'));
	const evidence = JSON.parse(fs.readFileSync(path.join(recovery, 'eski-baglanti-kaniti.json'), 'utf8'));
	const analysis = JSON.parse(fs.readFileSync(path.join(recovery, analysisName), 'utf8')).files;
	const qualifications = JSON.parse(fs.readFileSync(path.join(WP, 'data', 'content', 'qualifications.manifest.json'), 'utf8')).records;
	const fees = JSON.parse(fs.readFileSync(path.join(WP, 'data', 'content', 'fees.manifest.json'), 'utf8')).records;
	analysis.forEach((a) => {
		const f = inv.files.find((x) => x.uploads_rel === a.uploads_rel);
		if (!f || f.sha256 !== a.sha256) {
			throw new Error('analiz/envanter SHA-256 uyuşmuyor: ' + a.uploads_rel);
		}
	});
	const { rows, missingLinked } = map.classify({ files: inv.files, analysis, evidence, qualifications, fees });
	rows.sort((a, b) => (a.qualification_code || 'ZZ' + a.file_name).localeCompare(b.qualification_code || 'ZZ' + b.file_name) || a.file_name.localeCompare(b.file_name));

	const head = ['dosya_adi', 'ozgun_yol', 'sha256', 'boyut', 'sayfa', 'belge_turu', 'dokuman_no', 'revizyon', 'pdf_icerik_kodu', 'eski_sayfa_guncel', 'eski_sayfa_revizyon', 'yeterlilik_source_key', 'yeterlilik_kodu', 'yeterlilik_adi', 'seviye', 'ucret_source_key', 'kapsam_notu', 'eslesme_guveni', 'eski_sitedeki_durum', 'yayin_karari', 'kanit_ve_notlar'];
	const csv = [head.join(',')].concat(rows.map((r) => [
		r.file_name,
		'wp-content/' + 'uploads/' + r.uploads_rel,
		r.sha256,
		r.size,
		r.page_count,
		r.document_type_label,
		r.document_number + (r.document_number_source === 'dosya_adi' ? ' (dosya adından)' : ''),
		r.version,
		r.content_code,
		r.old_pages_current.map((p) => p.id + ' /' + p.slug + '/' + (p.code ? ' [' + p.code + ']' : ' [grup sayfası]')),
		r.old_pages_earlier.map((p) => p.id + ' /' + p.slug + '/'),
		r.qualification_source_key,
		r.qualification_code,
		r.qualification_name,
		r.qualification_level,
		r.fee_source_keys,
		r.scope_note,
		CONF_LABEL[r.confidence],
		CURRENCY_LABEL[r.currency],
		r.decision,
		r.notes,
	].map(csvCell).join(','))).join('\n') + '\n';

	const count = (f) => rows.reduce((m, r) => ((m[f(r)] = (m[f(r)] || 0) + 1), m), {});
	const conf = count((r) => r.confidence);
	const dec = count((r) => r.decision);
	const kinds = count((r) => r.document_type_label);
	const md = [];
	md.push('# Meslek PDF → yeterlilik eşleme tablosu');
	md.push('');
	md.push('> Üretici: `wordpress-site/tools/documents/build-occupation-document-map.js` (elle düzenlemeyin). Kaynak yedek: `' + inv.archive.file + '` (SHA-256 `' + inv.archive.sha256 + '`).');
	md.push('> Eşleme güveni, belgenin güncel/geçerli olduğu anlamına GELMEZ: `aday` belgeler de taslak aktarılır ve müşteri güncellik onayı bekler.');
	md.push('');
	md.push('| Özet | Sayı |');
	md.push('|---|---|');
	md.push('| Kurtarılan benzersiz PDF | ' + rows.length + ' |');
	Object.keys(kinds).sort().forEach((k) => md.push('| ' + k + ' | ' + kinds[k] + ' |'));
	Object.keys(conf).sort().forEach((k) => md.push('| Eşleme: ' + CONF_LABEL[k] + ' | ' + conf[k] + ' |'));
	Object.keys(dec).sort().forEach((k) => md.push('| Yayın kararı: ' + k + ' | ' + dec[k] + ' |'));
	md.push('| Belgesi doğrulanan farklı yeterlilik (aday) | ' + new Set(rows.filter((r) => r.decision === 'aday').map((r) => r.qualification_source_key)).size + ' |');
	md.push('| Eski sitede bağlı ama yedekte dosyası olmayan PDF | ' + missingLinked.length + ' |');
	md.push('');
	md.push('## Eşleme tablosu');
	md.push('');
	md.push('| # | Dosya | Tür | İçerik kodu | Eski sayfa (güncel) | Yeterlilik | Güven | Eski sitede | Karar | Notlar |');
	md.push('|---|---|---|---|---|---|---|---|---|---|');
	rows.forEach((r, i) => {
		md.push('| ' + [
			i + 1,
			'`' + r.file_name + '`<br>' + r.sha256.slice(0, 12) + '…',
			r.document_type_label + (r.document_number ? ' (' + r.document_number + (r.version ? ' ' + r.version : '') + ')' : ''),
			r.content_code || '—',
			r.old_pages_current.map((p) => p.id + (p.code ? ' [' + p.code + ']' : ' [grup]')).join(', ') || '—',
			r.qualification_code ? r.qualification_code + ' ' + r.qualification_name + (r.scope_note ? ' — kapsam: ' + r.scope_note : '') : '—',
			CONF_LABEL[r.confidence],
			CURRENCY_LABEL[r.currency],
			'**' + r.decision + '**',
			r.notes.join('; '),
		].map(mdCell).join(' | ') + ' |');
	});
	md.push('');
	md.push('## Eski sitede bağlı olup yedekte dosyası bulunmayan PDF bağlantıları');
	md.push('');
	md.push('| Dosya | Eski sayfa | Sayfa kodu |');
	md.push('|---|---|---|');
	missingLinked.forEach((m) => md.push('| `' + m.uploads_rel.split('/').pop() + '` | ' + m.page_id + ' /' + m.slug + '/ | ' + (m.page_code || '—') + ' |'));
	const aday = new Set(rows.filter((r) => r.decision === 'aday').map((r) => r.qualification_source_key));
	md.push('');
	md.push('## Belgesi doğrulanmamış yeni katalog yeterlilikleri (' + qualifications.filter((q) => !aday.has(q.source_key)).length + '/' + qualifications.length + ')');
	md.push('');
	md.push(qualifications.filter((q) => !aday.has(q.source_key)).map((q) => {
		const held = rows.filter((r) => r.qualification_source_key === q.source_key);
		return '- ' + q.code + ' ' + q.name + (held.length ? ' — bekletilen: ' + held.map((r) => '`' + r.file_name + '`').join(', ') : ' — kurtarılmış belge yok');
	}).join('\n'));
	md.push('');

	const manifest = manifestLib.fromRows(rows.filter((r) => r.decision === 'aday'), inv);
	return { rows, csv, md: md.join('\n'), manifest, missingLinked };
}

function main() {
	const recovery = arg('--recovery');
	const analysisName = arg('--analysis') || 'icerik-analizi.json';
	if (!recovery) {
		process.stderr.write('kullanım: --recovery <dizin> --analysis <ad.json> [--write|--check]\n');
		process.exit(2);
	}
	const out = build(recovery, analysisName);
	const manifestText = JSON.stringify(out.manifest, null, '\t') + '\n';
	const errs = manifestLib.validate(out.manifest, {
		qualifications: JSON.parse(fs.readFileSync(path.join(WP, 'data', 'content', 'qualifications.manifest.json'), 'utf8')).records,
		fees: JSON.parse(fs.readFileSync(path.join(WP, 'data', 'content', 'fees.manifest.json'), 'utf8')).records,
	});
	if (errs.length) {
		process.stderr.write('manifest doğrulama hatası:\n  ' + errs.join('\n  ') + '\n');
		process.exit(1);
	}
	const targets = [[OUT_CSV, out.csv], [OUT_MD, out.md], [OUT_MANIFEST, manifestText]];
	if (process.argv.includes('--check')) {
		let bad = 0;
		for (const [file, text] of targets) {
			const same = fs.existsSync(file) && fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') === text;
			process.stdout.write((same ? 'EŞİT   ' : 'FARKLI ') + path.relative(REPO, file) + '\n');
			bad += same ? 0 : 1;
		}
		process.exit(bad ? 1 : 0);
	}
	if (process.argv.includes('--write')) {
		for (const [file, text] of targets) {
			fs.mkdirSync(path.dirname(file), { recursive: true });
			fs.writeFileSync(file, text);
		}
	}
	const c = (f) => out.rows.reduce((m, r) => ((m[f(r)] = (m[f(r)] || 0) + 1), m), {});
	process.stdout.write(JSON.stringify({ rows: out.rows.length, confidence: c((r) => r.confidence), decision: c((r) => r.decision), currency: c((r) => r.currency), manifest_records: out.manifest.records.length, missing_linked: out.missingLinked.length }) + '\n');
}

if (require.main === module) {
	main();
}

module.exports = { build };
