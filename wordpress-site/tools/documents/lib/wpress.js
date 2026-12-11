'use strict';
/**
 * All-in-One WP Migration (.wpress) arşivi için SALT OKUNUR, fail-closed okuyucu.
 *
 * Biçim varsayımı (eklenti 7.x, sıkıştırmasız/şifresiz arşiv; package.json'da Encrypted/Compression yok):
 *   [başlık 4377 bayt][veri <size> bayt] ... [EOF: 4377 sıfır bayt]
 *   başlık = name(255) | size(14) | mtime(12) | prefix(4096); alanlar NUL ile doldurulmuş ASCII/UTF-8.
 * Okuyucu yalnız bu biçimi kabul eder; şifreli/sıkıştırılmış arşiv, bozuk dolgu, kesik başlık/veri,
 * eksik EOF bloğu, EOF sonrası veri ve aynı yolun iki kez geçmesi HATA'dır (sessiz atlama/seçim yok).
 *
 * Çıkarma: yalnız çağıranın verdiği göreli hedef yola, hedef kökün İÇİNE, var olmayan dosyaya ('wx')
 * yazılır; '..', mutlak yol, sürücü harfi, ters bölü, denetim karakteri, symlink ebeveyn reddedilir.
 * Yazılan dosya yeniden okunup boyut + SHA-256 kaynak veriyle karşılaştırılır.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const NAME_LEN = 255;
const SIZE_LEN = 14;
const MTIME_LEN = 12;
const PREFIX_LEN = 4096;
const HEADER_LEN = NAME_LEN + SIZE_LEN + MTIME_LEN + PREFIX_LEN; // 4377
const CHUNK = 1024 * 1024;
const DEFAULT_MAX_ENTRIES = 500000;

class WpressError extends Error {
	constructor(code, message) {
		super(message);
		this.code = code;
	}
}

const utf8 = new TextDecoder('utf-8', { fatal: true });

function field(buf, start, len, label) {
	const raw = buf.subarray(start, start + len);
	const nul = raw.indexOf(0);
	const end = nul === -1 ? len : nul;
	for (let i = end; i < len; i++) {
		if (raw[i] !== 0) {
			throw new WpressError('bad_padding', label + ' alanında NUL sonrası veri (bozuk başlık)');
		}
	}
	try {
		return utf8.decode(raw.subarray(0, end));
	} catch (e) {
		throw new WpressError('bad_encoding', label + ' alanı geçerli UTF-8 değil');
	}
}

function hasControl(s) {
	return /[\u0000-\u001f\u007f]/.test(s);
}

/** @returns {{eof: true}|{eof: false, name: string, size: number, mtime: number, prefix: string}} */
function parseHeader(buf) {
	if (!Buffer.isBuffer(buf) || buf.length !== HEADER_LEN) {
		throw new WpressError('truncated_header', 'kesik başlık (' + (buf ? buf.length : 0) + '/' + HEADER_LEN + ' bayt)');
	}
	let allZero = true;
	for (let i = 0; i < HEADER_LEN; i++) {
		if (buf[i] !== 0) {
			allZero = false;
			break;
		}
	}
	if (allZero) {
		return { eof: true };
	}
	const name = field(buf, 0, NAME_LEN, 'name');
	const sizeText = field(buf, NAME_LEN, SIZE_LEN, 'size');
	const mtimeText = field(buf, NAME_LEN + SIZE_LEN, MTIME_LEN, 'mtime');
	const prefix = field(buf, NAME_LEN + SIZE_LEN + MTIME_LEN, PREFIX_LEN, 'prefix');
	if (name === '' || name === '.' || name === '..' || /[\\/]/.test(name) || hasControl(name)) {
		throw new WpressError('bad_name', 'geçersiz girdi adı: ' + JSON.stringify(name));
	}
	if (!/^\d{1,14}$/.test(sizeText)) {
		throw new WpressError('bad_size', 'geçersiz boyut alanı: ' + JSON.stringify(sizeText));
	}
	const size = Number(sizeText);
	if (!Number.isSafeInteger(size)) {
		throw new WpressError('bad_size', 'boyut güvenli tamsayı değil: ' + sizeText);
	}
	if (!/^\d{0,12}$/.test(mtimeText)) {
		throw new WpressError('bad_mtime', 'geçersiz zaman alanı: ' + JSON.stringify(mtimeText));
	}
	if (prefix === '' || hasControl(prefix)) {
		throw new WpressError('bad_prefix', 'geçersiz yol öneki');
	}
	return { eof: false, name, size, mtime: mtimeText === '' ? 0 : Number(mtimeText), prefix };
}

/**
 * Arşiv içi yol (prefix + name) — yalnız GÖRÜNTÜLEME/eşleme için; dosya sistemine doğrudan kullanılmaz.
 * Arşivin kendisi ters bölü kullanıyorsa bu bilgi korunur (sessiz normalize yok).
 */
function archivePath(prefix, name) {
	return prefix === '.' ? name : prefix + '/' + name;
}

function readExactly(fd, buf, position) {
	let off = 0;
	while (off < buf.length) {
		const n = fs.readSync(fd, buf, off, buf.length - off, position + off);
		if (n === 0) {
			break;
		}
		off += n;
	}
	return off;
}

/**
 * Bütün girdileri sırayla doğrular ve listeler (veri okunmaz, yalnız atlanır).
 * @returns {{entries: Array, fileSize: number}}
 */
function listEntries(archiveFile, options) {
	const opts = options || {};
	const maxEntries = opts.maxEntries || DEFAULT_MAX_ENTRIES;
	const fd = fs.openSync(archiveFile, 'r');
	try {
		const fileSize = fs.fstatSync(fd).size;
		const entries = [];
		const seenPaths = new Set();
		let pos = 0;
		const head = Buffer.alloc(HEADER_LEN);
		for (;;) {
			if (pos === fileSize) {
				throw new WpressError('missing_eof', 'arşiv EOF bloğu olmadan bitti (kesik arşiv)');
			}
			const got = readExactly(fd, head, pos);
			if (got !== HEADER_LEN) {
				throw new WpressError('truncated_header', 'konum ' + pos + ': kesik başlık (' + got + '/' + HEADER_LEN + ')');
			}
			const h = parseHeader(head);
			if (h.eof) {
				if (pos + HEADER_LEN !== fileSize) {
					throw new WpressError('trailing_data', 'EOF bloğundan sonra ' + (fileSize - pos - HEADER_LEN) + ' bayt fazladan veri');
				}
				break;
			}
			const dataOffset = pos + HEADER_LEN;
			if (dataOffset + h.size > fileSize) {
				throw new WpressError('truncated_data', archivePath(h.prefix, h.name) + ': kesik veri (' + h.size + ' bayt bildirilmiş, ' + (fileSize - dataOffset) + ' kalan)');
			}
			if (entries.length >= maxEntries) {
				throw new WpressError('too_many_entries', 'girdi sınırı aşıldı (' + maxEntries + ')');
			}
			const entryPath = archivePath(h.prefix, h.name);
			if (seenPaths.has(entryPath)) {
				// Aynı yol iki kez: hangisinin "gerçek" olduğu belirsizdir; sessizce biri seçilmez.
				throw new WpressError('duplicate_path', entryPath + ': arşivde aynı yol birden çok kez');
			}
			seenPaths.add(entryPath);
			entries.push({
				index: entries.length,
				name: h.name,
				prefix: h.prefix,
				path: archivePath(h.prefix, h.name),
				size: h.size,
				mtime: h.mtime,
				headerOffset: pos,
				dataOffset,
			});
			pos = dataOffset + h.size;
		}
		return { entries, fileSize };
	} finally {
		fs.closeSync(fd);
	}
}

/** Bir girdinin verisini parça parça okur; her parça için cb(buf) çağrılır. */
function readEntryData(fd, entry, cb) {
	const buf = Buffer.alloc(CHUNK);
	let done = 0;
	while (done < entry.size) {
		const want = Math.min(CHUNK, entry.size - done);
		const got = readExactly(fd, buf.subarray(0, want), entry.dataOffset + done);
		if (got !== want) {
			throw new WpressError('truncated_data', entry.path + ': veri okunamadı (kesik)');
		}
		cb(buf.subarray(0, want));
		done += want;
	}
}

function hashEntry(fd, entry) {
	const h = crypto.createHash('sha256');
	readEntryData(fd, entry, (b) => h.update(b));
	return h.digest('hex');
}

/** İlk n baytı döndürür (imza kontrolü için). */
function peekEntry(fd, entry, n) {
	const len = Math.min(n, entry.size);
	const buf = Buffer.alloc(len);
	if (readExactly(fd, buf, entry.dataOffset) !== len) {
		throw new WpressError('truncated_data', entry.path + ': kesik veri');
	}
	return buf;
}

/**
 * Hedef kök içinde güvenli göreli çıktı yolu. Ayırıcı yalnız '/'.
 * @returns {string} reddedilirse WpressError atar.
 */
function assertSafeRelative(rel) {
	if (typeof rel !== 'string' || rel === '' || rel.length > 400) {
		throw new WpressError('unsafe_path', 'boş/aşırı uzun hedef yol');
	}
	if (rel.includes('\\') || rel.startsWith('/') || /^[A-Za-z]:/.test(rel) || hasControl(rel) || /[<>:"|?*]/.test(rel)) {
		throw new WpressError('unsafe_path', 'güvensiz hedef yol: ' + JSON.stringify(rel));
	}
	const parts = rel.split('/');
	for (const p of parts) {
		if (p === '' || p === '.' || p === '..' || /[. ]$/.test(p)) {
			throw new WpressError('unsafe_path', 'güvensiz yol parçası: ' + JSON.stringify(rel));
		}
	}
	return rel;
}

function isInside(root, target) {
	const r = path.relative(root, target);
	return r !== '' && !r.startsWith('..') && !path.isAbsolute(r);
}

/** Ebeveyn dizinleri tek tek oluşturur; var olan her parçanın gerçek dizin (symlink değil) ve kök içinde olduğunu doğrular. */
function ensureDirInside(root, relDir) {
	const realRoot = fs.realpathSync(root);
	let cur = realRoot;
	if (relDir === '') {
		return cur;
	}
	for (const part of relDir.split('/')) {
		cur = path.join(cur, part);
		let st = null;
		try {
			st = fs.lstatSync(cur);
		} catch (e) {
			if (e.code !== 'ENOENT') {
				throw e;
			}
		}
		if (st === null) {
			fs.mkdirSync(cur);
		} else if (st.isSymbolicLink() || !st.isDirectory()) {
			throw new WpressError('unsafe_path', 'hedef yolda symlink/dizin olmayan öğe: ' + cur);
		}
		if (!isInside(realRoot, fs.realpathSync(cur))) {
			throw new WpressError('unsafe_path', 'hedef kök dışına çıkış: ' + cur);
		}
	}
	return cur;
}

/**
 * Girdiyi destRoot/relOut'a çıkarır. Var olan dosya EZİLMEZ ('wx'). Yazılan dosya yeniden okunup doğrulanır.
 * @returns {{size: number, sha256: string, file: string}}
 */
function extractEntry(fd, entry, destRoot, relOut, options) {
	const opts = options || {};
	const maxSize = opts.maxSize || 200 * 1024 * 1024;
	assertSafeRelative(relOut);
	if (entry.size > maxSize) {
		throw new WpressError('too_large', entry.path + ': boyut sınırı aşıldı (' + entry.size + ' > ' + maxSize + ')');
	}
	const dir = ensureDirInside(destRoot, relOut.split('/').slice(0, -1).join('/'));
	const target = path.join(dir, relOut.split('/').pop());
	if (!isInside(fs.realpathSync(destRoot), target)) {
		throw new WpressError('unsafe_path', 'hedef kök dışı: ' + target);
	}
	const src = crypto.createHash('sha256');
	const out = fs.openSync(target, 'wx');
	try {
		readEntryData(fd, entry, (b) => {
			src.update(b);
			let off = 0;
			while (off < b.length) {
				off += fs.writeSync(out, b, off, b.length - off);
			}
		});
	} finally {
		fs.closeSync(out);
	}
	const srcHash = src.digest('hex');
	const written = fs.readFileSync(target);
	const outHash = crypto.createHash('sha256').update(written).digest('hex');
	if (written.length !== entry.size || outHash !== srcHash) {
		throw new WpressError('verify_failed', target + ': yazılan dosya kaynakla eşit değil');
	}
	return { size: written.length, sha256: outHash, file: target };
}

function sha256File(file) {
	const fd = fs.openSync(file, 'r');
	try {
		const h = crypto.createHash('sha256');
		const buf = Buffer.alloc(CHUNK);
		let pos = 0;
		for (;;) {
			const n = fs.readSync(fd, buf, 0, CHUNK, pos);
			if (n === 0) {
				break;
			}
			h.update(buf.subarray(0, n));
			pos += n;
		}
		return { sha256: h.digest('hex'), size: pos };
	} finally {
		fs.closeSync(fd);
	}
}

/** Test yardımcısı: verilen girdilerden geçerli bir .wpress baytı üretir. */
function buildArchive(items, options) {
	const opts = options || {};
	const parts = [];
	for (const it of items) {
		const h = Buffer.alloc(HEADER_LEN);
		h.write(it.name, 0, 'utf8');
		h.write(String(it.sizeOverride !== undefined ? it.sizeOverride : it.data.length), NAME_LEN, 'ascii');
		h.write(String(it.mtime || 1700000000), NAME_LEN + SIZE_LEN, 'ascii');
		h.write(it.prefix || '.', NAME_LEN + SIZE_LEN + MTIME_LEN, 'utf8');
		parts.push(h, it.data);
	}
	if (!opts.omitEof) {
		parts.push(Buffer.alloc(HEADER_LEN));
	}
	return Buffer.concat(parts);
}

module.exports = {
	HEADER_LEN,
	WpressError,
	parseHeader,
	listEntries,
	readEntryData,
	hashEntry,
	peekEntry,
	assertSafeRelative,
	extractEntry,
	sha256File,
	buildArchive,
	archivePath,
};
