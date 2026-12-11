'use strict';
/**
 * Meslek belgeleri aktarım manifesti (`data/documents/occupation-documents.manifest.json`) — üretim + FAIL-CLOSED doğrulama.
 * Aynı kurallar PHP tarafında MaviBelge_Core_Import_Document_Import::validate_manifest() içinde tekrarlanır (sözlük eşitliği testle
 * korunur). Manifest yalnız `aday` kararlı belgeleri taşır; hepsi TASLAK aktarılır (planned_record_status = draft) ve
 * güncellik onayı bekler (currency_approval = pending).
 */
const map = require('./occupation-map');

const SCHEMA_VERSION = '1.0.0';
const RECORD_TYPE = 'occupation_documents';
const DOCUMENT_TYPES = ['inceleme_talimati', 'inceleme_formu', 'belgelendirme_programi'];
const RECORD_KEYS = ['source_key', 'title', 'document_type', 'document_number', 'version', 'scope_note', 'qualification_source_keys', 'fee_source_keys', 'file', 'evidence', 'planned_record_status', 'currency_approval'];
const FILE_KEYS = ['name', 'original_uploads_path', 'sha256', 'size', 'page_count'];
const EVIDENCE_KEYS = ['old_page_ids', 'content_code', 'confidence'];
const TOP_KEYS = ['schema_version', 'record_type', 'source', 'count', 'records'];
const SOURCE_KEYS = ['archive_file', 'archive_sha256', 'tool'];
const MAX_FILE_SIZE = 20 * 1024 * 1024;
const SOURCE_KEY_RE = /^document:\d{2}UY\d{4}-\d:(inceleme-talimati|inceleme-formu|belgelendirme-programi)$/;
const FILE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,180}\.pdf$/;

function fromRows(rows, inventory) {
	const records = rows.map((r) => ({
		source_key: map.sourceKey(r),
		title: map.title(r),
		document_type: r.document_kind,
		document_number: r.document_number,
		version: r.version,
		scope_note: r.scope_note,
		qualification_source_keys: [r.qualification_source_key],
		fee_source_keys: r.scope_note ? r.fee_source_keys.filter((k) => map.tokens(k).join(' ').includes(map.tokens(r.scope_note).join(' '))) : [],
		file: {
			name: map.packageFileName(r),
			original_uploads_path: r.uploads_rel,
			sha256: r.sha256,
			size: r.size,
			page_count: r.page_count,
		},
		evidence: {
			old_page_ids: r.old_pages_current.map((p) => p.id),
			content_code: r.content_code,
			confidence: r.confidence,
		},
		planned_record_status: 'draft',
		currency_approval: 'pending',
	}));
	records.sort((a, b) => a.source_key.localeCompare(b.source_key));
	return {
		schema_version: SCHEMA_VERSION,
		record_type: RECORD_TYPE,
		source: { archive_file: inventory.archive.file, archive_sha256: inventory.archive.sha256, tool: 'wordpress-site/tools/documents/build-occupation-document-map.js' },
		count: records.length,
		records,
	};
}

function closedKeys(obj, keys, label, errs) {
	if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
		errs.push(label + ': nesne değil');
		return false;
	}
	Object.keys(obj).forEach((k) => {
		if (!keys.includes(k)) {
			errs.push(label + ': bilinmeyen alan ' + k);
		}
	});
	keys.forEach((k) => {
		if (!(k in obj)) {
			errs.push(label + ': eksik alan ' + k);
		}
	});
	return true;
}

function str(v, max) {
	return typeof v === 'string' && v.length <= max && !/[\u0000-\u001f<>]/.test(v);
}

/** @returns {string[]} hata listesi (boş = geçerli) */
function validate(doc, catalog) {
	const errs = [];
	if (!closedKeys(doc, TOP_KEYS, 'manifest', errs)) {
		return errs;
	}
	if (doc.schema_version !== SCHEMA_VERSION || doc.record_type !== RECORD_TYPE) {
		errs.push('manifest: şema/tür uyuşmuyor');
	}
	closedKeys(doc.source, SOURCE_KEYS, 'source', errs);
	if (!doc.source || !/^[0-9a-f]{64}$/.test(doc.source.archive_sha256 || '')) {
		errs.push('source.archive_sha256 geçersiz');
	}
	if (!Array.isArray(doc.records) || doc.count !== doc.records.length) {
		errs.push('records/count tutarsız');
		return errs;
	}
	const qualBy = new Map(catalog.qualifications.map((q) => [q.source_key, q]));
	const feeBy = new Map(catalog.fees.map((f) => [f.source_key, f]));
	const seenKey = new Set();
	const seenSha = new Set();
	const seenName = new Set();
	doc.records.forEach((r, i) => {
		const L = 'records[' + i + ']';
		if (!closedKeys(r, RECORD_KEYS, L, errs)) {
			return;
		}
		if (!SOURCE_KEY_RE.test(r.source_key || '')) {
			errs.push(L + ': source_key biçimi');
		} else if (seenKey.has(r.source_key)) {
			errs.push(L + ': yinelenen source_key');
		}
		seenKey.add(r.source_key);
		if (!str(r.title, 200) || r.title.trim() === '') {
			errs.push(L + ': başlık');
		}
		if (!DOCUMENT_TYPES.includes(r.document_type)) {
			errs.push(L + ': document_type');
		} else if (SOURCE_KEY_RE.test(r.source_key || '') && !r.source_key.endsWith(':' + r.document_type.replace(/_/g, '-'))) {
			errs.push(L + ': source_key türü document_type ile uyuşmuyor');
		}
		if (!str(r.document_number, 20) || !/^[A-Z0-9.]*$/.test(r.document_number)) {
			errs.push(L + ': document_number');
		}
		if (!str(r.version, 40) || !str(r.scope_note, 120)) {
			errs.push(L + ': version/scope_note');
		}
		if (!Array.isArray(r.qualification_source_keys) || r.qualification_source_keys.length === 0) {
			errs.push(L + ': en az bir yeterlilik gerekli');
		} else {
			r.qualification_source_keys.forEach((k) => {
				const q = qualBy.get(k);
				if (!q) {
					errs.push(L + ': katalogda olmayan yeterlilik ' + k);
				} else if (SOURCE_KEY_RE.test(r.source_key || '') && r.source_key.split(':')[1] !== q.code.replace(/\/\d{2}$/, '')) {
					errs.push(L + ': source_key kodu yeterlilik koduyla uyuşmuyor (' + q.code + ')');
				}
			});
			if (new Set(r.qualification_source_keys).size !== r.qualification_source_keys.length) {
				errs.push(L + ': yinelenen yeterlilik');
			}
		}
		if (!Array.isArray(r.fee_source_keys)) {
			errs.push(L + ': fee_source_keys');
		} else {
			r.fee_source_keys.forEach((k) => {
				const f = feeBy.get(k);
				if (!f || !r.qualification_source_keys.includes(f.qualification_source_key)) {
					errs.push(L + ': ücret ' + k + ' bu belgenin yeterliliğine bağlı değil');
				}
			});
			if (r.fee_source_keys.length && r.scope_note === '') {
				errs.push(L + ': tarifeye daraltılan belgede kapsam notu zorunlu');
			}
		}
		if (closedKeys(r.file, FILE_KEYS, L + '.file', errs)) {
			if (!FILE_NAME_RE.test(r.file.name || '')) {
				errs.push(L + ': dosya adı güvensiz');
			} else if (seenName.has(r.file.name.toLowerCase())) {
				errs.push(L + ': yinelenen dosya adı');
			}
			seenName.add(String(r.file.name).toLowerCase());
			if (!/^[0-9a-f]{64}$/.test(r.file.sha256 || '')) {
				errs.push(L + ': sha256');
			} else if (seenSha.has(r.file.sha256)) {
				errs.push(L + ': aynı PDF iki kayıtta (tek kayıt + çoklu yeterlilik kullanılmalı)');
			}
			seenSha.add(r.file.sha256);
			if (!Number.isInteger(r.file.size) || r.file.size <= 0 || r.file.size > MAX_FILE_SIZE) {
				errs.push(L + ': boyut');
			}
			if (!Number.isInteger(r.file.page_count) || r.file.page_count <= 0) {
				errs.push(L + ': sayfa sayısı');
			}
			if (!str(r.file.original_uploads_path, 260) || /\.\.|^\//.test(r.file.original_uploads_path)) {
				errs.push(L + ': özgün yol');
			}
		}
		if (closedKeys(r.evidence, EVIDENCE_KEYS, L + '.evidence', errs)) {
			if (r.evidence.confidence !== 'dogrulandi') {
				errs.push(L + ': yalnız doğrulanmış eşleme aktarılabilir');
			}
			if (!Array.isArray(r.evidence.old_page_ids) || r.evidence.old_page_ids.length === 0 || !r.evidence.old_page_ids.every((x) => Number.isInteger(x) && x > 0)) {
				errs.push(L + ': eski sayfa kanıtı');
			}
		}
		if (r.planned_record_status !== 'draft' || r.currency_approval !== 'pending') {
			errs.push(L + ': taslak + güncellik onayı bekliyor olmalı');
		}
	});
	return errs;
}

module.exports = { SCHEMA_VERSION, RECORD_TYPE, DOCUMENT_TYPES, RECORD_KEYS, FILE_KEYS, EVIDENCE_KEYS, FILE_NAME_RE, SOURCE_KEY_RE, MAX_FILE_SIZE, fromRows, validate };
