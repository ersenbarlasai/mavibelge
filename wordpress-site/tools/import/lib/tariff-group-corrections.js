'use strict';
/**
 * Meslek grubu düzeltme katmanı (2026-12-09) — TEK okuyucu + TEK doğrulayıcı + TEK uygulayıcı.
 *
 * Neden var: dondurulmuş `tanitim-site/assets/data/{sectors,qualifications,fees}.js` 2026-08-28 "sektör revizyonu"nda
 * meslekleri içerik benzerliğine göre yeniden sınıflandırmıştı (Elektrik -> Enerji; liman makineleri -> İş Makineleri;
 * metal kesim/levha -> Makine). Müşteri talimatıyla site meslek grupları ücret tarifesindeki grup başlıklarına göre
 * olmalıdır. Kaynak dondurulmuş olduğundan düzeltme WordPress tarafında, açık ve sürümlü bu dosyada tutulur:
 *   wordpress-site/data/content/tariff-group-corrections.json
 * Üretici (build-manifest.js) bu katmanı deterministik uygular; doğrulayıcı (validate-manifest-set.js) her kaydı
 * "dondurulmuş kaynak + bu katman" ile alan alan karşılaştırır. Üretilen JSON elle değiştirilmez.
 *
 * Kurallar (fail-closed; ihlal = hata listesi, istisna yok):
 * - Kapalı anahtar kümeleri; bilinmeyen alan reddedilir.
 * - Her `from` değeri dondurulmuş kaynaktaki GÜNCEL değere birebir eşit olmalı (kaynak değişirse katman bayattır).
 * - Her `to` gerçek bir grup (kaynak sektörleri + added_sectors) olmalı; from === to yasak; çift kayıt yasak.
 * - Ücret düzeltmesi yalnız grubu değiştirir; source_key DEĞİŞMEZ (anahtarın sektör parçası ilk aktarımdaki kimliktir).
 * - Yeterlilik grupları = bağlı ücretlerin (düzeltilmiş) gruplarının sıralı birleşimi; katmandaki `to` bununla eşit olmalı.
 */
const fs = require('fs');
const path = require('path');
const { sha256Hex } = require('./hash');

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..', '..');
const CORRECTIONS_REL_PATH = 'wordpress-site/data/content/tariff-group-corrections.json';

const TOP_KEYS = ['schema_version', 'record_type', 'correction_version', 'decided_on', 'basis', 'evidence', 'added_sectors', 'sector_field_changes', 'fee_group_changes', 'qualification_group_changes'];
const EVIDENCE_KEYS = ['file', 'pdf_file', 'pdf_sha256'];
const ADDED_SECTOR_KEYS = ['slug', 'name', 'description', 'icon', 'image', 'pdf_group'];
const SECTOR_FIELD_KEYS = ['slug', 'field', 'from', 'to'];
const SECTOR_FIELDS = ['name', 'description', 'icon', 'image'];
const FEE_CHANGE_KEYS = ['source_key', 'source_index', 'profession_name', 'level', 'qualification_code', 'from', 'to', 'evidence'];
const FEE_EVIDENCE_KEYS = ['pdf', 'page', 'group', 'observation_index', 'observed_name'];
const QUAL_CHANGE_KEYS = ['source_key', 'code', 'name', 'level', 'from', 'to', 'fee_source_keys'];
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** Kaynak alan adı (sectors.js) <- manifest alan adı. */
const SECTOR_SOURCE_FIELD = { name: 'name', description: 'desc', icon: 'icon', image: 'image' };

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
function sortedUnique(list) {
	return Array.from(new Set(list)).sort();
}

/**
 * Düzeltme dosyasının özeti: UTF-8 metnin CRLF -> LF normalize edilmiş baytlarının SHA-256'sı. Satır sonundan bağımsızdır
 * (Windows autocrlf çalışma ağacı ile LF klonu AYNI özeti verir; 55 CRLF'e duyarlı kaynak dosyası listesine eklenmez).
 * PHP tarafı (MaviBelge_Core_Import_Group_Correction::digest_raw()) aynı kuralı uygular.
 */
function correctionsDigest(raw) {
	const CRLF = String.fromCharCode(13, 10);
	const LF = String.fromCharCode(10);
	const text = Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw);
	return sha256Hex(Buffer.from(text.split(CRLF).join(LF), 'utf8'));
}

/** Düzeltme dosyasını okur (yalnız sabit yol). @returns {{data: object, repoRelativePath: string, sha256: string}} */
function readCorrections() {
	const raw = fs.readFileSync(path.join(REPO_ROOT, CORRECTIONS_REL_PATH));
	return { data: JSON.parse(raw.toString('utf8')), repoRelativePath: CORRECTIONS_REL_PATH, sha256: correctionsDigest(raw) };
}

/** Sektör/yeterlilik zarf notu: düzeltme katmanının kimliği (dosya, sürüm, LF-normalize özet). */
function correctionNote(corrections) {
	return 'Meslek grubu düzeltme katmanı uygulandı: ' + corrections.repoRelativePath + ' (sürüm ' + corrections.data.correction_version + ', karar ' + corrections.data.decided_on + ', LF-normalize sha256 ' + corrections.sha256 + '). Gruplar fiyat tarifesindeki gruplardır (MYK resmî sektör sınıflaması değil); kaynakta olmayan gruplar (' + (corrections.data.added_sectors || []).map(function (s) { return s.slug; }).join(', ') + ') bu katmandan eklenir — kayıt `source` alanı dosyanın dondurulmuş katalog kaynağını gösterir.';
}

/**
 * Katmanı dondurulmuş kaynakla birlikte doğrular. `sources` = extractAll() çıktısı (sectors/qualifications/fees).
 * @returns {string[]} hata listesi
 */
function validateCorrections(doc, sources) {
	const errors = [];
	if (!exactKeys(doc, TOP_KEYS, 'tariff-group-corrections', errors)) return errors;
	if ('1.0.0' !== doc.schema_version) errors.push('tariff-group-corrections: schema_version "1.0.0" olmalı.');
	if ('tariff_group_corrections' !== doc.record_type) errors.push('tariff-group-corrections: record_type "tariff_group_corrections" olmalı.');
	if ('string' !== typeof doc.correction_version || !/^\d{4}-\d{2}-\d{2}\.\d+$/.test(doc.correction_version)) errors.push('tariff-group-corrections: correction_version "YYYY-MM-DD.N" olmalı.');
	if ('string' !== typeof doc.decided_on || !/^\d{4}-\d{2}-\d{2}$/.test(doc.decided_on)) errors.push('tariff-group-corrections: decided_on "YYYY-MM-DD" olmalı.');
	if ('string' !== typeof doc.basis || doc.basis.length < 20 || doc.basis.length > 2000) errors.push('tariff-group-corrections: basis 20-2000 karakter olmalı.');
	exactKeys(doc.evidence, EVIDENCE_KEYS, 'evidence', errors);
	['added_sectors', 'sector_field_changes', 'fee_group_changes', 'qualification_group_changes'].forEach((k) => {
		if (!Array.isArray(doc[k])) errors.push('tariff-group-corrections.' + k + ': liste olmalı.');
	});
	if (errors.length) return errors;

	const srcSectors = sources.sectors.data;
	const srcSlugs = srcSectors.map((s) => s.slug);
	const groupSet = new Set(srcSlugs);
	doc.added_sectors.forEach((s, i) => {
		const label = 'added_sectors[' + i + ']';
		if (!exactKeys(s, ADDED_SECTOR_KEYS, label, errors)) return;
		if ('string' !== typeof s.slug || !SLUG_RE.test(s.slug)) errors.push(label + ': slug biçimi geçersiz.');
		else if (groupSet.has(s.slug)) errors.push(label + ': slug zaten var (' + s.slug + ').');
		['name', 'description', 'icon', 'image', 'pdf_group'].forEach((k) => {
			if ('string' !== typeof s[k]) errors.push(label + '.' + k + ': metin olmalı.');
		});
		if ('string' === typeof s.name && '' === s.name.trim()) errors.push(label + '.name boş olamaz.');
		groupSet.add(s.slug);
	});

	const seenSectorField = new Set();
	doc.sector_field_changes.forEach((c, i) => {
		const label = 'sector_field_changes[' + i + ']';
		if (!exactKeys(c, SECTOR_FIELD_KEYS, label, errors)) return;
		const src = srcSectors.find((s) => s.slug === c.slug);
		if (!src) {
			errors.push(label + ': kaynakta olmayan grup (' + c.slug + ').');
			return;
		}
		if (SECTOR_FIELDS.indexOf(c.field) === -1) errors.push(label + ': alan izinli değil (' + c.field + ').');
		else if ((src[SECTOR_SOURCE_FIELD[c.field]] || '') !== c.from) errors.push(label + ': from kaynaktaki güncel değerle uyuşmuyor (katman bayat).');
		if ('string' !== typeof c.to || c.to === c.from) errors.push(label + ': to metin olmalı ve from ile farklı olmalı.');
		const key = c.slug + '|' + c.field;
		if (seenSectorField.has(key)) errors.push(label + ': aynı grup alanı iki kez değiştiriliyor.');
		seenSectorField.add(key);
	});

	const srcFees = sources.fees.data;
	const feeChangeByKey = {};
	doc.fee_group_changes.forEach((c, i) => {
		const label = 'fee_group_changes[' + i + ']';
		if (!exactKeys(c, FEE_CHANGE_KEYS, label, errors)) return;
		exactKeys(c.evidence, FEE_EVIDENCE_KEYS, label + '.evidence', errors);
		const src = srcFees[c.source_index];
		if (!Number.isInteger(c.source_index) || !src) {
			errors.push(label + ': source_index kaynakta yok.');
			return;
		}
		if (src.sector !== c.from) errors.push(label + ': from (' + c.from + ') kaynaktaki güncel grupla (' + src.sector + ') uyuşmuyor (katman bayat).');
		if (src.name !== c.profession_name || src.level !== c.level || (src.qualificationCode || '') !== c.qualification_code) errors.push(label + ': ad/seviye/kod kaynakla uyuşmuyor.');
		if (!groupSet.has(c.to)) errors.push(label + ': to gerçek bir grup değil (' + c.to + ').');
		if (c.to === c.from) errors.push(label + ': from ile to aynı.');
		if (Object.prototype.hasOwnProperty.call(feeChangeByKey, c.source_key)) errors.push(label + ': aynı ücret iki kez düzeltiliyor.');
		feeChangeByKey[c.source_key] = c;
		const { slugify } = require('./slug');
		const expectedKey = 'fee:' + src.sector + ':' + src.level + ':' + slugify(src.name);
		if (expectedKey !== c.source_key) errors.push(label + ': source_key dondurulmuş kaynaktan türetilen kimlikle (' + expectedKey + ') uyuşmuyor.');
	});

	// Yeterlilik grupları: bağlı ücretlerin düzeltilmiş gruplarının sıralı birleşimi (türetilir; katman bununla EŞİT olmalı).
	const { slugify } = require('./slug');
	const feeGroupsByCode = {};
	const feeKeysByCode = {};
	srcFees.forEach((f) => {
		if (!f.qualificationCode) return;
		const key = 'fee:' + f.sector + ':' + f.level + ':' + slugify(f.name);
		const group = feeChangeByKey[key] ? feeChangeByKey[key].to : f.sector;
		(feeGroupsByCode[f.qualificationCode] = feeGroupsByCode[f.qualificationCode] || []).push(group);
		(feeKeysByCode[f.qualificationCode] = feeKeysByCode[f.qualificationCode] || []).push(key);
	});
	const qualChangeByKey = {};
	doc.qualification_group_changes.forEach((c, i) => {
		const label = 'qualification_group_changes[' + i + ']';
		if (!exactKeys(c, QUAL_CHANGE_KEYS, label, errors)) return;
		const src = sources.qualifications.data.find((q) => 'qualification:' + q.code === c.source_key);
		if (!src) {
			errors.push(label + ': kaynakta olmayan yeterlilik (' + c.source_key + ').');
			return;
		}
		if (src.code !== c.code || src.name !== c.name || src.level !== c.level) errors.push(label + ': kod/ad/seviye kaynakla uyuşmuyor.');
		if (JSON.stringify(c.from) !== JSON.stringify([src.sector])) errors.push(label + ': from kaynaktaki güncel grupla uyuşmuyor (katman bayat).');
		if (!Array.isArray(c.to) || 0 === c.to.length || JSON.stringify(c.to) !== JSON.stringify(sortedUnique(c.to)) || c.to.some((g) => !groupSet.has(g))) errors.push(label + ': to sıralı, tekrarsız, gerçek grup listesi olmalı.');
		const derived = sortedUnique(feeGroupsByCode[src.code] || []);
		if (JSON.stringify(c.to) !== JSON.stringify(derived)) errors.push(label + ': to bağlı ücretlerin gruplarıyla (' + derived.join(',') + ') uyuşmuyor.');
		if (JSON.stringify(c.fee_source_keys) !== JSON.stringify(feeKeysByCode[src.code] || [])) errors.push(label + ': fee_source_keys bağlı ücret kimlikleriyle uyuşmuyor.');
		if (Object.prototype.hasOwnProperty.call(qualChangeByKey, c.source_key)) errors.push(label + ': aynı yeterlilik iki kez düzeltiliyor.');
		qualChangeByKey[c.source_key] = c;
	});
	// Tamlık: grubu türetimle değişen HER yeterlilik katmanda açıkça listelenmeli (sessiz türetim yok).
	sources.qualifications.data.forEach((q) => {
		const derived = sortedUnique(feeGroupsByCode[q.code] || [q.sector]);
		const changed = JSON.stringify(derived) !== JSON.stringify([q.sector]);
		const key = 'qualification:' + q.code;
		if (changed && !qualChangeByKey[key]) errors.push('qualification_group_changes: ' + key + ' grubu ücretlerle değişiyor (' + derived.join(',') + ') ama katmanda listelenmemiş.');
	});
	return errors;
}

/** Uygulayıcı yardımcıları (doğrulanmış katman için). */
function index(doc) {
	const feeTo = {};
	(doc.fee_group_changes || []).forEach((c) => { feeTo[c.source_key] = c; });
	const qualTo = {};
	(doc.qualification_group_changes || []).forEach((c) => { qualTo[c.source_key] = c; });
	const sectorFields = {};
	(doc.sector_field_changes || []).forEach((c) => {
		(sectorFields[c.slug] = sectorFields[c.slug] || {})[c.field] = c.to;
	});
	return { feeTo, qualTo, sectorFields, addedSectors: doc.added_sectors || [] };
}

/** Boş katman (düzeltme yok) — yalnız sentetik test girdileri için. */
function emptyCorrections() {
	return { added_sectors: [], sector_field_changes: [], fee_group_changes: [], qualification_group_changes: [] };
}

module.exports = { CORRECTIONS_REL_PATH, readCorrections, correctionsDigest, correctionNote, validateCorrections, index, emptyCorrections, SECTOR_SOURCE_FIELD };
