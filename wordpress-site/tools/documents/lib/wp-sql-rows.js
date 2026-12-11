'use strict';
/**
 * All-in-One WP Migration `database.sql` için HEDEFLİ, salt okunur satır ayrıştırıcı.
 *
 * Yalnız `INSERT INTO `<önek>posts` VALUES (...);` ve `...postmeta...` satırları işlenir; kullanıcı,
 * yorum, form, güvenlik günlüğü vb. tablolar AYRIŞTIRILMAZ (satır başı eşleşmediği için hiç okunmaz).
 * SQL ÇALIŞTIRILMAZ, hiçbir veritabanına yüklenmez; değerler yalnız MySQL dize/sayı/NULL literal'i olarak çözülür.
 * Biçim dışı (yarım tuple, bilinmeyen kaçış, fazla/eksik sütun) satır HATA'dır.
 */

const POSTS_COLUMNS = [
	'ID', 'post_author', 'post_date', 'post_date_gmt', 'post_content', 'post_title', 'post_excerpt',
	'post_status', 'comment_status', 'ping_status', 'post_password', 'post_name', 'to_ping', 'pinged',
	'post_modified', 'post_modified_gmt', 'post_content_filtered', 'post_parent', 'guid', 'menu_order',
	'post_type', 'post_mime_type', 'comment_count',
];
const POSTMETA_COLUMNS = ['meta_id', 'post_id', 'meta_key', 'meta_value'];

class SqlRowError extends Error {}

const ESC = { '0': '\0', "'": "'", '"': '"', b: '\b', n: '\n', r: '\r', t: '\t', Z: '\x1a', '\\': '\\', '%': '\\%', _: '\\_' };

/** "(a,'b',NULL)" biçimindeki TEK tuple'ı çözer. */
function parseTuple(text, start) {
	let i = start;
	if (text[i] !== '(') {
		throw new SqlRowError('tuple "(" ile başlamıyor');
	}
	i++;
	const values = [];
	for (;;) {
		while (text[i] === ' ') {
			i++;
		}
		if (text[i] === "'") {
			i++;
			let out = '';
			for (;;) {
				if (i >= text.length) {
					throw new SqlRowError('kapanmamış dize');
				}
				const c = text[i];
				if (c === '\\') {
					const n = text[i + 1];
					if (!Object.prototype.hasOwnProperty.call(ESC, n)) {
						throw new SqlRowError('bilinmeyen kaçış: \\' + n);
					}
					out += ESC[n];
					i += 2;
				} else if (c === "'") {
					if (text[i + 1] === "'") {
						out += "'";
						i += 2;
					} else {
						i++;
						break;
					}
				} else {
					out += c;
					i++;
				}
			}
			values.push(out);
		} else if (text.startsWith('NULL', i)) {
			values.push(null);
			i += 4;
		} else {
			const m = /^-?\d+(?:\.\d+)?/.exec(text.slice(i, i + 40));
			if (!m) {
				throw new SqlRowError('tanınmayan değer konum ' + i);
			}
			values.push(m[0]);
			i += m[0].length;
		}
		while (text[i] === ' ') {
			i++;
		}
		if (text[i] === ',') {
			i++;
			continue;
		}
		if (text[i] === ')') {
			return { values, end: i + 1 };
		}
		throw new SqlRowError('beklenmeyen karakter konum ' + i);
	}
}

/**
 * @param {string} line Tek satır.
 * @param {string} table Önek sonrası tablo adı ('posts' | 'postmeta').
 * @param {string} prefix Tablo öneki (AI1WM: 'SERVMASK_PREFIX_').
 * @returns {object|null} Satır o tabloya ait değilse null; aitse sütun adlı nesne.
 */
function parseInsertLine(line, table, prefix) {
	const head = 'INSERT INTO `' + prefix + table + '` VALUES ';
	if (!line.startsWith(head)) {
		return null;
	}
	const cols = table === 'posts' ? POSTS_COLUMNS : table === 'postmeta' ? POSTMETA_COLUMNS : null;
	if (!cols) {
		throw new SqlRowError('desteklenmeyen tablo: ' + table);
	}
	const { values, end } = parseTuple(line, head.length);
	const rest = line.slice(end).replace(/\r$/, '');
	if (rest !== ';') {
		throw new SqlRowError(table + ': satırda tek tuple bekleniyordu (kalan: ' + JSON.stringify(rest.slice(0, 20)) + ')');
	}
	if (values.length !== cols.length) {
		throw new SqlRowError(table + ': ' + cols.length + ' sütun bekleniyordu, ' + values.length + ' bulundu');
	}
	const row = {};
	cols.forEach((c, k) => {
		row[c] = values[k];
	});
	return row;
}

/** Metindeki .pdf bağlantılarını (href/src/url/JSON kaçışlı) çıkarır; tekrarsız, sıralı. */
function extractPdfUrls(text) {
	if (typeof text !== 'string' || text === '') {
		return [];
	}
	const norm = text.replace(/\\\//g, '/');
	const found = new Set();
	const re = /(?:https?:)?\/\/[^\s"'<>()]+?\.pdf\b|\/wp-content\/uploads\/[^\s"'<>()]+?\.pdf\b/gi;
	let m;
	while ((m = re.exec(norm)) !== null) {
		found.add(m[0]);
	}
	return Array.from(found).sort();
}

/** URL'yi uploads altındaki göreli yola çevirir ('2024/08/X.pdf'); uploads değilse null. %-kodlamayı çözer. */
function uploadsRelative(url) {
	const m = /\/wp-content\/uploads\/(.+\.pdf)$/i.exec(url);
	if (!m) {
		return null;
	}
	let rel = m[1];
	try {
		rel = decodeURIComponent(rel);
	} catch (e) {
		return null;
	}
	return rel;
}

module.exports = { POSTS_COLUMNS, POSTMETA_COLUMNS, SqlRowError, parseTuple, parseInsertLine, extractPdfUrls, uploadsRelative };
