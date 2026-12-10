'use strict';
/**
 * Ücret tarifesi fiyat düzeltme katmanı (2026-12-10) — TEK okuyucu + TEK doğrulayıcı + TEK uygulayıcı.
 *
 * Neden var: dondurulmuş `tanitim-site/assets/data/fees.js` ve `tanitim-site/ucret/*.pdf` değiştirilemez. Kurum yeni bir
 * tarife PDF'i yayımladığında değişen tutar WordPress tarafında, açık ve sürümlü bu dosyada tutulur:
 *   wordpress-site/data/content/tariff-price-corrections.json
 * Yeni PDF kanıt olarak `wordpress-site/data/sources/ucret/` altında saklanır; SHA-256 burada sabitlenir.
 * Üretici (build-manifest.js) bu katmanı deterministik uygular; doğrulayıcı (validate-manifest-set.js) her tutarı
 * "dondurulmuş kaynak + bu katman" ile karşılaştırır. Üretilen JSON elle değiştirilmez.
 *
 * Kurallar (fail-closed; ihlal = hata listesi, istisna yok):
 * - Kapalı anahtar kümeleri; bilinmeyen alan reddedilir.
 * - Yalnız TUTAR değişir: ad, seviye, kod, grup, etiket, birim, seçenek sayısı, KDV/basım, source_key DEĞİŞMEZ.
 * - Her `from_amount_try` dondurulmuş kaynaktaki GÜNCEL tutara birebir eşit olmalı (kaynak değişirse katman bayattır).
 * - `to_amount_try` pozitif tam TL; from ile aynı olamaz; aynı ücret seçeneği iki kez düzeltilemez.
 * - Kanıt PDF'lerinin (yeni ve yerine geçtiği eski) SHA-256'sı diskteki dosyayla eşit olmalı.
 * - PDF ile tutar karşılaştırması onay matrisinde (tools/fees/build-approval-matrix.js, pdf-observations.json) yapılır.
 */
const fs = require('fs');
const path = require('path');
const { sha256Hex } = require('./hash');
const { slugify } = require('./slug');

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..', '..');
const PRICE_CORRECTIONS_REL_PATH = 'wordpress-site/data/content/tariff-price-corrections.json';
const EVIDENCE_DIR_REL = 'wordpress-site/data/sources/ucret/';
const FROZEN_PDF_DIR_REL = 'tanitim-site/ucret/';

const TOP_KEYS = ['schema_version', 'record_type', 'correction_version', 'decided_on', 'basis', 'evidence', 'fee_price_changes'];
const EVIDENCE_KEYS = ['pdf_file', 'pdf_sha256', 'replaces_pdf_file', 'replaces_pdf_sha256'];
const CHANGE_KEYS = ['source_key', 'source_index', 'profession_name', 'level', 'qualification_code', 'option_index', 'option_label', 'from_amount_try', 'to_amount_try', 'evidence'];
const CHANGE_EVIDENCE_KEYS = ['page', 'observation_index', 'observed_name'];
const SHA_RE = /^[0-9a-f]{64}$/;

function isPlainObject(v) {
	return null !== v && 'object' === typeof v && !Array.isArray(v);
}
function exactKeys(obj, keys, label, errors) {
	if (!isPlainObject(obj)) {
		errors.push(label + ': nesne olmalı.');
		return false;
	}
	const extra = Object.keys(obj).filter((k) => keys.indexOf(k) === -1);
	const missing = keys.filter((k) => !Object.prototype.hasOwnProperty.call(obj, k));
	if (extra.length) errors.push(label + ': beklenmeyen alan(lar): ' + extra.join(', '));
	if (missing.length) errors.push(label + ': eksik alan(lar): ' + missing.join(', '));
	return 0 === extra.length && 0 === missing.length;
}
function isPositiveInt(v) {
	return Number.isInteger(v) && v > 0;
}

/** Katman dosyasının özeti: CRLF -> LF normalize edilmiş UTF-8 baytlarının SHA-256'sı (satır sonundan bağımsız). */
function priceCorrectionsDigest(raw) {
	const CRLF = String.fromCharCode(13, 10);
	const LF = String.fromCharCode(10);
	const text = Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw);
	return sha256Hex(Buffer.from(text.split(CRLF).join(LF), 'utf8'));
}

/** Katmanı okur (yalnız sabit yol). @returns {{data: object, repoRelativePath: string, sha256: string}} */
function readPriceCorrections() {
	const raw = fs.readFileSync(path.join(REPO_ROOT, PRICE_CORRECTIONS_REL_PATH));
	return { data: JSON.parse(raw.toString('utf8')), repoRelativePath: PRICE_CORRECTIONS_REL_PATH, sha256: priceCorrectionsDigest(raw) };
}

/** Kanıt dosyasının SHA-256'sı; yol izinli dizin dışındaysa veya dosya yoksa null. */
function evidenceFileSha(relPath, allowedPrefix) {
	if ('string' !== typeof relPath || 0 !== relPath.indexOf(allowedPrefix) || -1 !== relPath.indexOf('..') || !/\.pdf$/.test(relPath)) return null;
	const abs = path.join(REPO_ROOT, relPath);
	if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return null;
	return sha256Hex(fs.readFileSync(abs));
}

/**
 * Katmanı dondurulmuş ücret kaynağıyla birlikte doğrular. `sources.fees.data` = fees.js satırları.
 * @param {object} doc
 * @param {object} sources
 * @param {{skipPdfHash?: boolean}} [opts] Yalnız sentetik testler için; üretim yolunda PDF özetleri HER ZAMAN doğrulanır.
 * @returns {string[]} hata listesi
 */
function validatePriceCorrections(doc, sources, opts) {
	opts = opts || {};
	const errors = [];
	if (!exactKeys(doc, TOP_KEYS, 'tariff-price-corrections', errors)) return errors;
	if ('1.0.0' !== doc.schema_version) errors.push('tariff-price-corrections: schema_version "1.0.0" olmalı.');
	if ('tariff_price_corrections' !== doc.record_type) errors.push('tariff-price-corrections: record_type "tariff_price_corrections" olmalı.');
	if ('string' !== typeof doc.correction_version || !/^\d{4}-\d{2}-\d{2}\.\d+$/.test(doc.correction_version)) errors.push('tariff-price-corrections: correction_version "YYYY-MM-DD.N" olmalı.');
	if ('string' !== typeof doc.decided_on || !/^\d{4}-\d{2}-\d{2}$/.test(doc.decided_on)) errors.push('tariff-price-corrections: decided_on "YYYY-MM-DD" olmalı.');
	if ('string' !== typeof doc.basis || doc.basis.length < 20 || doc.basis.length > 2000) errors.push('tariff-price-corrections: basis 20-2000 karakter olmalı.');
	if (!Array.isArray(doc.fee_price_changes)) errors.push('tariff-price-corrections.fee_price_changes: liste olmalı.');
	if (exactKeys(doc.evidence, EVIDENCE_KEYS, 'evidence', errors)) {
		const ev = doc.evidence;
		if (!SHA_RE.test(ev.pdf_sha256 || '') || !SHA_RE.test(ev.replaces_pdf_sha256 || '')) errors.push('evidence: pdf_sha256 ve replaces_pdf_sha256 64 küçük-hex olmalı.');
		if (ev.pdf_sha256 === ev.replaces_pdf_sha256) errors.push('evidence: yeni PDF eskisinin aynısı olamaz.');
		if (!opts.skipPdfHash) {
			if (evidenceFileSha(ev.pdf_file, EVIDENCE_DIR_REL) !== ev.pdf_sha256) errors.push('evidence.pdf_file: ' + EVIDENCE_DIR_REL + ' altında olmalı, var olmalı ve SHA-256 eşleşmeli.');
			if (evidenceFileSha(ev.replaces_pdf_file, FROZEN_PDF_DIR_REL) !== ev.replaces_pdf_sha256) errors.push('evidence.replaces_pdf_file: ' + FROZEN_PDF_DIR_REL + ' altında olmalı, var olmalı ve SHA-256 eşleşmeli.');
		}
	}
	if (errors.length) return errors;

	const srcFees = sources.fees.data;
	const seen = new Set();
	doc.fee_price_changes.forEach((c, i) => {
		const label = 'fee_price_changes[' + i + ']';
		if (!exactKeys(c, CHANGE_KEYS, label, errors)) return;
		exactKeys(c.evidence, CHANGE_EVIDENCE_KEYS, label + '.evidence', errors);
		const src = Number.isInteger(c.source_index) ? srcFees[c.source_index] : null;
		if (!src) {
			errors.push(label + ': source_index kaynakta yok.');
			return;
		}
		if (src.name !== c.profession_name || src.level !== c.level || (src.qualificationCode || '') !== c.qualification_code) errors.push(label + ': ad/seviye/kod kaynakla uyuşmuyor.');
		const expectedKey = 'fee:' + src.sector + ':' + src.level + ':' + slugify(src.name);
		if (expectedKey !== c.source_key) errors.push(label + ': source_key dondurulmuş kaynaktan türetilen kimlikle (' + expectedKey + ') uyuşmuyor.');
		const opt = Array.isArray(src.options) && Number.isInteger(c.option_index) ? src.options[c.option_index] : null;
		if (!opt) {
			errors.push(label + ': option_index kaynaktaki seçeneklerde yok.');
			return;
		}
		if ((opt.label || '').trim() !== c.option_label) errors.push(label + ': option_label kaynakla uyuşmuyor.');
		if (opt.amount !== c.from_amount_try) errors.push(label + ': from_amount_try (' + c.from_amount_try + ') kaynaktaki güncel tutarla (' + opt.amount + ') uyuşmuyor (katman bayat).');
		if (!isPositiveInt(c.to_amount_try)) errors.push(label + ': to_amount_try pozitif tam TL olmalı.');
		else if (c.to_amount_try === c.from_amount_try) errors.push(label + ': from ile to aynı.');
		if (isPlainObject(c.evidence)) {
			if (c.evidence.page !== src.sourcePage) errors.push(label + '.evidence.page kaynak sayfasıyla (' + src.sourcePage + ') uyuşmuyor.');
			if (c.evidence.observation_index !== c.source_index) errors.push(label + '.evidence.observation_index source_index ile aynı olmalı.');
			if ('string' !== typeof c.evidence.observed_name || '' === c.evidence.observed_name.trim()) errors.push(label + '.evidence.observed_name boş olamaz.');
		}
		const key = c.source_key + '#' + c.option_index;
		if (seen.has(key)) errors.push(label + ': aynı ücret seçeneği iki kez düzeltiliyor.');
		seen.add(key);
	});
	return errors;
}

/** Uygulayıcı: source_key -> { option_index -> to_amount_try }. */
function index(doc) {
	const bySourceKey = {};
	((doc && doc.fee_price_changes) || []).forEach((c) => {
		(bySourceKey[c.source_key] = bySourceKey[c.source_key] || {})[c.option_index] = c.to_amount_try;
	});
	return bySourceKey;
}

/** Kaynak seçeneklerine katmanı uygular (girdiyi değiştirmez). Seçenek yoksa kaynağı aynen döndürür. */
function applyToOptions(sourceKey, sourceOptions, idx) {
	const changes = idx[sourceKey];
	if (!changes || !Array.isArray(sourceOptions)) return sourceOptions;
	return sourceOptions.map((o, i) => (Object.prototype.hasOwnProperty.call(changes, i) ? Object.assign({}, o, { amount: changes[i] }) : o));
}

/** Boş katman — yalnız sentetik test girdileri için. */
function emptyPriceCorrections() {
	return { fee_price_changes: [] };
}

module.exports = { PRICE_CORRECTIONS_REL_PATH, EVIDENCE_DIR_REL, readPriceCorrections, priceCorrectionsDigest, validatePriceCorrections, index, applyToOptions, emptyPriceCorrections };
