#!/usr/bin/env node
'use strict';
/**
 * Eski site .wpress yedeğinden MESLEĞE ÖZGÜ kamuya açık PDF'leri depo DIŞINA kurtarır ve eski
 * sayfa → PDF bağlantı kanıtını (yalnız kamuya açık alanlar) çıkarır. Yedek SALT OKUNUR açılır.
 *
 *   node tools/documents/recover-occupation-pdfs.js --archive <a.wpress> --out <yeni-dizin> [--compare <b.wpress> ...]
 *
 * Seçim (yalnız ÇIKARMA kapsamı; sınıflandırma içerikten ayrıca yapılır):
 *   uploads/ altında .pdf VE (ad T50. ile başlar | -BPF.pdf ile biter | BP-<n>- ile başlar
 *   | yayımlanmış bir sayfa/yazı bu PDF'e bağlanıyor ve o sayfanın başlığı MYK kodu içeriyor).
 * Okunan SQL: yalnız posts + postmeta satırları; kullanıcı/form/yorum/güvenlik tabloları hiç ayrıştırılmaz.
 * Çıktıya yalnız kamuya açık alanlar yazılır: sayfa ID/slug/başlık/durum/tür, PDF yolları, ek ID'leri.
 * --out VAR OLMAMALI (ezme yok); üst dizin var olmalı.
 */
const fs = require('fs');
const path = require('path');
const wp = require('./lib/wpress');
const sql = require('./lib/wp-sql-rows');

const SQL_PREFIX = 'SERVMASK_PREFIX_';
const MYK_CODE_RE = /\b\d{2}UY\d{4}-\d\/\d{2}\b/;

function arg(name, all) {
	const out = [];
	for (let i = 2; i < process.argv.length; i++) {
		if (process.argv[i] === name && i + 1 < process.argv.length) {
			out.push(process.argv[i + 1]);
		}
	}
	return all ? out : out[0];
}

function nameSelected(uploadsRel) {
	const base = uploadsRel.split('/').pop();
	return /^T50\./i.test(base) || /-BPF\.pdf$/i.test(base) || /^BP-\d+-/i.test(base);
}

function readSqlLines(archive, entries) {
	const e = entries.find((x) => x.path === 'database.sql');
	if (!e) {
		throw new wp.WpressError('no_sql', 'arşivde database.sql yok');
	}
	const fd = fs.openSync(archive, 'r');
	try {
		const bufs = [];
		wp.readEntryData(fd, e, (b) => bufs.push(Buffer.from(b)));
		return Buffer.concat(bufs).toString('utf8').split('\n');
	} finally {
		fs.closeSync(fd);
	}
}

/** Kamuya açık bağlantı kanıtı: sayfa/yazı → PDF, revizyon geçmişi, ek kayıtları. */
function collectLinkEvidence(lines) {
	const posts = new Map();
	const attachedFile = new Map();
	const menuPdf = [];
	for (const line of lines) {
		const p = sql.parseInsertLine(line, 'posts', SQL_PREFIX);
		if (p) {
			posts.set(Number(p.ID), {
				id: Number(p.ID),
				type: p.post_type,
				status: p.post_status,
				title: p.post_title,
				slug: p.post_name,
				parent: Number(p.post_parent),
				modified: p.post_modified,
				mime: p.post_mime_type,
				pdfs: sql.extractPdfUrls(p.post_content).map(sql.uploadsRelative).filter(Boolean),
			});
			continue;
		}
		const m = sql.parseInsertLine(line, 'postmeta', SQL_PREFIX);
		if (m) {
			if (m.meta_key === '_wp_attached_file' && /\.pdf$/i.test(m.meta_value || '')) {
				attachedFile.set(Number(m.post_id), m.meta_value);
			} else if (m.meta_key === '_menu_item_url' && /\.pdf/i.test(m.meta_value || '')) {
				menuPdf.push({ menu_item_id: Number(m.post_id), pdfs: sql.extractPdfUrls(m.meta_value).map(sql.uploadsRelative).filter(Boolean) });
			}
		}
	}
	const pages = [];
	const revisionsByParent = new Map();
	for (const p of posts.values()) {
		if (p.type === 'revision' && p.pdfs.length) {
			if (!revisionsByParent.has(p.parent)) {
				revisionsByParent.set(p.parent, []);
			}
			revisionsByParent.get(p.parent).push({ revision_id: p.id, modified: p.modified, pdfs: p.pdfs });
		}
	}
	for (const p of posts.values()) {
		if ((p.type === 'page' || p.type === 'post') && p.status === 'publish' && (p.pdfs.length || revisionsByParent.has(p.id))) {
			const revs = (revisionsByParent.get(p.id) || []).sort((a, b) => (a.modified < b.modified ? -1 : 1));
			const earlier = new Set();
			revs.forEach((r) => r.pdfs.forEach((x) => (p.pdfs.includes(x) ? null : earlier.add(x))));
			pages.push({
				page_id: p.id,
				type: p.type,
				slug: p.slug,
				title: p.title,
				myk_code_in_title: (MYK_CODE_RE.exec(p.title) || [null])[0],
				modified: p.modified,
				current_pdfs: p.pdfs,
				earlier_revision_pdfs: Array.from(earlier).sort(),
			});
		}
	}
	pages.sort((a, b) => a.page_id - b.page_id);
	const attachments = [];
	for (const [id, file] of attachedFile) {
		const post = posts.get(id);
		attachments.push({ attachment_id: id, file, parent: post ? post.parent : null, status: post ? post.status : null });
	}
	attachments.sort((a, b) => a.attachment_id - b.attachment_id);
	return { pages, attachments, menu_pdf_links: menuPdf, posts_parsed: posts.size };
}

function stamp() {
	const d = new Date();
	const p = (n) => String(n).padStart(2, '0');
	return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
}

function main() {
	const archive = arg('--archive');
	const out = arg('--out');
	const compares = arg('--compare', true);
	if (!archive || !out) {
		process.stderr.write('kullanım: --archive <a.wpress> --out <yeni-dizin> [--compare <b.wpress>]\n');
		process.exit(2);
	}
	if (fs.existsSync(out)) {
		process.stderr.write('HATA: çıktı dizini zaten var (ezme yok): ' + out + '\n');
		process.exit(2);
	}
	if (!fs.statSync(path.dirname(path.resolve(out))).isDirectory()) {
		process.stderr.write('HATA: üst dizin yok\n');
		process.exit(2);
	}
	const before = fs.statSync(archive);
	process.stdout.write('arşiv SHA-256 hesaplanıyor…\n');
	const archiveHash = wp.sha256File(archive);
	const { entries, fileSize } = wp.listEntries(archive);
	const lines = readSqlLines(archive, entries);
	const evidence = collectLinkEvidence(lines);

	const linkedByTitledPage = new Set();
	for (const pg of evidence.pages) {
		if (pg.myk_code_in_title) {
			pg.current_pdfs.forEach((x) => linkedByTitledPage.add(x));
		}
	}
	const pdfEntries = entries.filter((e) => /\.pdf$/i.test(e.name) && e.path.startsWith('uploads/'));
	const selected = pdfEntries.filter((e) => {
		const rel = e.path.slice('uploads/'.length);
		return nameSelected(rel) || linkedByTitledPage.has(rel);
	});

	fs.mkdirSync(out);
	const pdfRoot = path.join(out, 'pdf');
	fs.mkdirSync(pdfRoot);
	const fd = fs.openSync(archive, 'r');
	const files = [];
	try {
		for (const e of selected) {
			const rel = e.path.slice('uploads/'.length);
			const head = wp.peekEntry(fd, e, 5).toString('latin1');
			const res = wp.extractEntry(fd, e, pdfRoot, rel, { maxSize: 50 * 1024 * 1024 });
			files.push({
				archive_path: e.path,
				uploads_rel: rel,
				file_name: e.name,
				recovered_file: path.relative(out, res.file).split(path.sep).join('/'),
				size: res.size,
				sha256: res.sha256,
				pdf_signature: head === '%PDF-',
				mtime: e.mtime,
				selected_by: nameSelected(rel) ? 'name' : 'linked_titled_page',
			});
		}
	} finally {
		fs.closeSync(fd);
	}
	const byHash = {};
	files.forEach((f) => {
		(byHash[f.sha256] = byHash[f.sha256] || []).push(f.uploads_rel);
	});
	files.forEach((f) => {
		f.duplicate_of = byHash[f.sha256].length > 1 ? byHash[f.sha256].filter((x) => x !== f.uploads_rel) : [];
	});

	const comparisons = [];
	for (const other of compares) {
		const o = wp.listEntries(other);
		const ofd = fs.openSync(other, 'r');
		try {
			const map = new Map(o.entries.map((e) => [e.path, e]));
			let same = 0;
			let differ = 0;
			let missing = 0;
			const diffs = [];
			for (const f of files) {
				const oe = map.get(f.archive_path);
				if (!oe) {
					missing++;
					diffs.push({ path: f.archive_path, state: 'missing' });
					continue;
				}
				const h = wp.hashEntry(ofd, oe);
				if (h === f.sha256) {
					same++;
				} else {
					differ++;
					diffs.push({ path: f.archive_path, state: 'different', sha256: h });
				}
			}
			comparisons.push({
				archive: path.basename(other),
				size: fs.statSync(other).size,
				pdf_count: o.entries.filter((e) => /\.pdf$/i.test(e.name)).length,
				same,
				different: differ,
				missing,
				details: diffs,
			});
		} finally {
			fs.closeSync(ofd);
		}
	}

	const after = fs.statSync(archive);
	const inventory = {
		generated_at: new Date().toISOString(),
		tool: 'wordpress-site/tools/documents/recover-occupation-pdfs.js',
		reader_assumptions: 'AI1WM .wpress 7.x: 4377 baytlık başlık (255/14/12/4096), şifresiz/sıkıştırmasız; EOF bloğu zorunlu; kesik/bozuk girdi HATA',
		archive: {
			file: path.basename(archive),
			size: fileSize,
			sha256: archiveHash.sha256,
			mtime_before: before.mtime.toISOString(),
			mtime_after: after.mtime.toISOString(),
			unchanged: before.size === after.size && before.mtimeMs === after.mtimeMs,
			entries: entries.length,
			pdf_total: entries.filter((e) => /\.pdf$/i.test(e.name)).length,
			pdf_t50: pdfEntries.filter((e) => /^T50\./i.test(e.name)).length,
			pdf_bpf: pdfEntries.filter((e) => /-BPF\.pdf$/i.test(e.name)).length,
		},
		selected: files.length,
		unique_sha256: Object.keys(byHash).length,
		files,
		comparisons,
	};
	fs.writeFileSync(path.join(out, 'kurtarma-envanteri.json'), JSON.stringify(inventory, null, 1) + '\n', { flag: 'wx' });
	fs.writeFileSync(path.join(out, 'eski-baglanti-kaniti.json'), JSON.stringify(evidence, null, 1) + '\n', { flag: 'wx' });
	process.stdout.write(
		'tamam: ' + files.length + ' PDF çıkarıldı (' + Object.keys(byHash).length + ' benzersiz), %PDF imzası ' +
			files.filter((f) => f.pdf_signature).length + '/' + files.length + ', sayfa kanıtı ' + evidence.pages.length +
			', arşiv değişmedi: ' + inventory.archive.unchanged + '\n'
	);
}

if (require.main === module) {
	try {
		main();
	} catch (e) {
		process.stderr.write('HATA (' + (e.code || 'error') + '): ' + e.message + '\n');
		process.exit(1);
	}
}

module.exports = { nameSelected, collectLinkEvidence, stamp };
