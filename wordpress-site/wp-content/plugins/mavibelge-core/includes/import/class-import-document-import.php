<?php
/**
 * 2026-12-10 — MESLEK PDF BELGELERİ AKTARIMI: eski sitenin yedeğinden kurtarılıp eski meslek sayfası bağlantısı + PDF içindeki
 * MYK kodu/seviyesiyle doğrulanan belgeleri, mevcut `mb_dokuman` modeline TASLAK olarak aktaran dar araç (önizleme / uygula /
 * geri al). İkinci bir doküman sistemi yoktur.
 *
 * Kaynak: `data/documents/occupation-documents.manifest.json` (tools/documents/build-occupation-document-map.js üretir) ve aynı
 * dizindeki `files/<ad>.pdf`. Manifest KAPALI şemadır (Node doğrulayıcısıyla aynı kurallar); yalnız `dogrulandi` eşlemeler ve
 * `draft` + `currency_approval: pending` kayıtlar kabul edilir. Eşleme güveni GÜNCELLİK ONAYI DEĞİLDİR: hiçbir kayıt yayınlanmaz.
 *
 * Kayıt başına durum (önizleme):
 *  - `ready`               : doküman yok; TASLAK oluşturulacak. Ek: aynı SHA-256'lı PDF varsa YENİDEN KULLANILIR, yoksa oluşturulur.
 *  - `applied`             : aynı kaynak anahtarlı doküman var ve aktarım SHA'sı aynı (ikinci çalıştırma no-op; yönetici
 *                            düzenlemeleri EZİLMEZ — var olan kayıt hiç güncellenmez).
 *  - `new_version_pending` : aynı kaynak anahtarlı doküman var ama başka bir PDF sürümüyle aktarılmış: ÜZERİNE YAZILMAZ, atlanır,
 *                            yönetici yeni sürümü elle (yeni ek olarak) seçer.
 *  - engeller              : `file_missing`, `file_invalid` (ad/boyut/imza/SHA), `qualification_missing`, `fee_missing`,
 *                            `fee_not_related`, `title_conflict` (aynı başlıklı aktarım dışı doküman), `duplicate_target`,
 *                            `lookup_failed`. Herhangi bir engel varsa uygulama YAPILMAZ (hepsi ya da hiçbiri).
 *
 * Güvenlik: onay ifadesi `BELGE AKTAR <özet ilk 12>` / `BELGE AKTARIM GERI AL <özet ilk 12>`; tek transaction (oluştur -> katı
 * readback -> durum -> audit -> commit); hata olursa transaction geri alınır ve bu çalıştırmanın kopyaladığı dosyalar telafi
 * edilir. Geri alma YALNIZ son uygulamanın oluşturduğu ve o zamandan beri DEĞİŞMEMİŞ dokümanları siler; ek yalnız bu uygulama
 * oluşturduysa ve başka hiçbir doküman kullanmıyorsa silinir (önceden var olan/paylaşılan medya asla silinmez).
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class MaviBelge_Core_Import_Document_Import {

	const IMPORT_VERSION  = '2026-12-10.1';
	const SCHEMA_VERSION  = '1.0.0';
	const RECORD_TYPE     = 'occupation_documents';
	const PLAN_SCHEMA     = 'mavibelge-document-import-plan/1';
	const ROLLBACK_SCHEMA = 'mavibelge-document-import-rollback/1';
	const STATE_SCHEMA    = 'mavibelge-document-import-state/1';
	const MANIFEST_FILE   = 'occupation-documents.manifest.json';
	const FILES_DIR       = 'files';
	const MAX_FILE_SIZE   = 20971520; // 20 MiB — Node doğrulayıcısıyla aynı.
	const MAX_RECORDS     = 500;

	/** Manifest sözlüğü — tools/documents/lib/occupation-documents-manifest.js ile BİREBİR (statik sözleşme testi korur). */
	const TOP_KEYS      = array( 'schema_version', 'record_type', 'source', 'count', 'records' );
	const SOURCE_KEYS   = array( 'archive_file', 'archive_sha256', 'tool' );
	const RECORD_KEYS   = array( 'source_key', 'title', 'document_type', 'document_number', 'version', 'scope_note', 'qualification_source_keys', 'fee_source_keys', 'file', 'evidence', 'planned_record_status', 'currency_approval' );
	const FILE_KEYS     = array( 'name', 'original_uploads_path', 'sha256', 'size', 'page_count' );
	const EVIDENCE_KEYS = array( 'old_page_ids', 'content_code', 'confidence' );
	const SOURCE_KEY_RE = '/^document:\d{2}UY\d{4}-\d:(inceleme-talimati|inceleme-formu|belgelendirme-programi)\z/';
	const FILE_NAME_RE  = '/^[A-Za-z0-9][A-Za-z0-9._-]{0,180}\.pdf\z/';

	const READY_STATUSES   = array( 'ready' );
	const BLOCKER_STATUSES = array( 'file_missing', 'file_invalid', 'qualification_missing', 'fee_missing', 'fee_not_related', 'title_conflict', 'duplicate_target', 'lookup_failed' );

	const STATUS_LABELS = array(
		'ready'                 => 'Taslak oluşturulacak',
		'applied'               => 'Zaten aktarılmış (değişiklik yok; yönetici düzenlemeleri korunur)',
		'new_version_pending'   => 'Aynı belge başka bir PDF sürümüyle var — üzerine yazılmaz, atlanır',
		'file_missing'          => 'Paket dosyası bulunamadı',
		'file_invalid'          => 'Paket dosyası doğrulanamadı (ad/boyut/PDF imzası/SHA-256)',
		'qualification_missing' => 'İlgili yeterlilik sitede bulunamadı',
		'fee_missing'           => 'Kapsam tarifesi sitede bulunamadı',
		'fee_not_related'       => 'Kapsam tarifesi bu yeterliliğe bağlı değil',
		'title_conflict'        => 'Aynı başlıklı, aktarım dışı bir doküman var',
		'duplicate_target'      => 'Aynı kaynak anahtarlı birden çok kayıt var',
		'lookup_failed'         => 'Kayıt sorgusu güvenle tamamlanamadı',
	);

	/** @var MaviBelge_Core_Import_Document_Store */
	private $store;
	/** @var MaviBelge_Core_Import_Transaction */
	private $tx;
	/** @var MaviBelge_Core_Import_Run_Store */
	private $runStore;
	/** @var MaviBelge_Core_Import_Audit_Sink */
	private $audit;
	/** @var callable () => array{ok: bool, document: array|null, digest: string|null, errors: string[], files_dir: string|null} */
	private $manifestLoader;
	/** @var callable|null */
	private $cacheBump;

	public function __construct(
		MaviBelge_Core_Import_Document_Store $store,
		MaviBelge_Core_Import_Transaction $tx,
		MaviBelge_Core_Import_Run_Store $runStore,
		MaviBelge_Core_Import_Audit_Sink $audit,
		callable $manifestLoader,
		callable $cacheBump = null
	) {
		$this->store          = $store;
		$this->tx             = $tx;
		$this->runStore       = $runStore;
		$this->audit          = $audit;
		$this->manifestLoader = $manifestLoader;
		$this->cacheBump      = $cacheBump;
	}

	/* ------------------------------------------------------------------ *
	 * SAF: manifest + dosya doğrulaması
	 * ------------------------------------------------------------------ */

	public static function confirm_phrase( $mode, $digest ) {
		if ( ! MaviBelge_Core_Import_Apply_Plan::is_digest( $digest ) ) {
			return null;
		}
		if ( 'apply' === $mode ) {
			return 'BELGE AKTAR ' . substr( $digest, 0, 12 );
		}
		if ( 'rollback' === $mode ) {
			return 'BELGE AKTARIM GERI AL ' . substr( $digest, 0, 12 );
		}
		return null;
	}

	/**
	 * Kapalı manifest doğrulaması (yeterlilik/ücret varlığı burada DEĞİL, önizlemede sitede çözülür).
	 *
	 * @param mixed $doc
	 * @return string[] Hata listesi (boş = geçerli). Mutlak yol içermez.
	 */
	public static function validate_manifest( $doc ) {
		$errors = array();
		if ( ! is_array( $doc ) || ! self::has_exact_keys( $doc, self::TOP_KEYS ) ) {
			return array( 'manifest: üst alanlar kapalı şemaya uymuyor.' );
		}
		if ( self::SCHEMA_VERSION !== $doc['schema_version'] || self::RECORD_TYPE !== $doc['record_type'] ) {
			$errors[] = 'manifest: şema sürümü/kayıt türü uyuşmuyor.';
		}
		if ( ! is_array( $doc['source'] ) || ! self::has_exact_keys( $doc['source'], self::SOURCE_KEYS ) || ! is_string( $doc['source']['archive_sha256'] ) || 1 !== preg_match( '/^[0-9a-f]{64}\z/', $doc['source']['archive_sha256'] ) ) {
			$errors[] = 'manifest: source alanı geçersiz.';
		}
		if ( ! is_array( $doc['records'] ) || array_values( $doc['records'] ) !== $doc['records'] || ! is_int( $doc['count'] ) || count( $doc['records'] ) !== $doc['count'] || $doc['count'] > self::MAX_RECORDS ) {
			$errors[] = 'manifest: records/count tutarsız.';
			return $errors;
		}
		$seenKey  = array();
		$seenSha  = array();
		$seenName = array();
		foreach ( $doc['records'] as $i => $r ) {
			$label = 'records[' . $i . ']';
			if ( ! is_array( $r ) || ! self::has_exact_keys( $r, self::RECORD_KEYS ) ) {
				$errors[] = $label . ': alanlar kapalı şemaya uymuyor.';
				continue;
			}
			if ( ! is_string( $r['source_key'] ) || 1 !== preg_match( self::SOURCE_KEY_RE, $r['source_key'] ) || isset( $seenKey[ $r['source_key'] ] ) ) {
				$errors[] = $label . ': source_key geçersiz veya yinelenmiş.';
			} else {
				$seenKey[ $r['source_key'] ] = true;
				if ( ! is_string( $r['document_type'] ) || substr( $r['source_key'], -strlen( str_replace( '_', '-', $r['document_type'] ) ) - 1 ) !== ':' . str_replace( '_', '-', $r['document_type'] ) ) {
					$errors[] = $label . ': source_key türü document_type ile uyuşmuyor.';
				}
			}
			if ( ! is_string( $r['document_type'] ) || ! in_array( $r['document_type'], MaviBelge_Core_Meta_Schema::OCCUPATION_DOCUMENT_TYPES, true ) ) {
				$errors[] = $label . ': document_type geçersiz.';
			}
			if ( ! self::safe_text( $r['title'], 200 ) || '' === trim( $r['title'] ) ) {
				$errors[] = $label . ': başlık geçersiz.';
			}
			if ( ! self::safe_text( $r['document_number'], 20 ) || 1 !== preg_match( '/^[A-Z0-9.]*\z/', $r['document_number'] ) || ! self::safe_text( $r['version'], 40 ) || ! self::safe_text( $r['scope_note'], 120 ) ) {
				$errors[] = $label . ': numara/sürüm/kapsam alanı geçersiz.';
			}
			if ( ! self::string_list( $r['qualification_source_keys'], '/^qualification:\d{2}UY\d{4}-\d(\/\d{2})?\z/' ) || array() === $r['qualification_source_keys'] ) {
				$errors[] = $label . ': yeterlilik listesi geçersiz.';
			}
			if ( ! self::string_list( $r['fee_source_keys'], '/^fee:[a-z0-9-]+:\d:[a-z0-9-]+\z/' ) || ( array() !== $r['fee_source_keys'] && '' === $r['scope_note'] ) ) {
				$errors[] = $label . ': tarife listesi geçersiz (tarifeye daraltılan belgede kapsam notu zorunlu).';
			}
			$f = $r['file'];
			if ( ! is_array( $f ) || ! self::has_exact_keys( $f, self::FILE_KEYS ) || ! is_string( $f['name'] ) || 1 !== preg_match( self::FILE_NAME_RE, $f['name'] )
				|| ! is_string( $f['sha256'] ) || 1 !== preg_match( '/^[0-9a-f]{64}\z/', $f['sha256'] ) || ! is_int( $f['size'] ) || $f['size'] <= 0 || $f['size'] > self::MAX_FILE_SIZE
				|| ! is_int( $f['page_count'] ) || $f['page_count'] <= 0 || ! self::safe_text( $f['original_uploads_path'], 260 ) || false !== strpos( $f['original_uploads_path'], '..' ) ) {
				$errors[] = $label . ': dosya alanı geçersiz.';
			} else {
				$lower = strtolower( $f['name'] );
				if ( isset( $seenSha[ $f['sha256'] ] ) || isset( $seenName[ $lower ] ) ) {
					$errors[] = $label . ': aynı PDF/dosya adı iki kayıtta.';
				}
				$seenSha[ $f['sha256'] ] = true;
				$seenName[ $lower ]      = true;
			}
			$e = $r['evidence'];
			if ( ! is_array( $e ) || ! self::has_exact_keys( $e, self::EVIDENCE_KEYS ) || 'dogrulandi' !== $e['confidence'] || ! is_array( $e['old_page_ids'] ) || array() === $e['old_page_ids'] ) {
				$errors[] = $label . ': yalnız doğrulanmış eşleme aktarılabilir.';
			}
			if ( 'draft' !== $r['planned_record_status'] || 'pending' !== $r['currency_approval'] ) {
				$errors[] = $label . ': kayıt taslak ve güncellik onayı bekliyor olmalı.';
			}
		}
		return $errors;
	}

	/**
	 * Paket dosyası: sabit ad kalıbı, dizin içinde (symlink yok), boyut + `%PDF-` imzası + SHA-256 manifestle birebir.
	 *
	 * @return array{ok: bool, path: string|null, status: string|null}
	 */
	public static function verify_package_file( $filesDir, array $file ) {
		if ( ! is_string( $filesDir ) || '' === $filesDir || ! is_string( $file['name'] ) || 1 !== preg_match( self::FILE_NAME_RE, $file['name'] ) ) {
			return array( 'ok' => false, 'path' => null, 'status' => 'file_invalid' );
		}
		$base = realpath( $filesDir );
		if ( false === $base || ! is_dir( $base ) ) {
			return array( 'ok' => false, 'path' => null, 'status' => 'file_missing' );
		}
		$candidate = rtrim( $base, '/\\' ) . DIRECTORY_SEPARATOR . $file['name'];
		if ( ! file_exists( $candidate ) ) {
			return array( 'ok' => false, 'path' => null, 'status' => 'file_missing' );
		}
		$real = realpath( $candidate );
		if ( is_link( $candidate ) || false === $real || 0 !== strpos( $real, rtrim( $base, '/\\' ) . DIRECTORY_SEPARATOR ) || ! is_file( $real ) || ! is_readable( $real ) ) {
			return array( 'ok' => false, 'path' => null, 'status' => 'file_invalid' );
		}
		$size = filesize( $real );
		if ( false === $size || $size !== $file['size'] || $size > self::MAX_FILE_SIZE ) {
			return array( 'ok' => false, 'path' => null, 'status' => 'file_invalid' );
		}
		$fh = @fopen( $real, 'rb' ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		if ( false === $fh ) {
			return array( 'ok' => false, 'path' => null, 'status' => 'file_invalid' );
		}
		$head = fread( $fh, 5 );
		fclose( $fh );
		if ( '%PDF-' !== $head || @hash_file( 'sha256', $real ) !== $file['sha256'] ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors
			return array( 'ok' => false, 'path' => null, 'status' => 'file_invalid' );
		}
		return array( 'ok' => true, 'path' => $real, 'status' => null );
	}

	/**
	 * Audit bağlamının KAPALI doğrulaması (yalnız kimlik, karar, ek kimliği/eylemi, SHA-256; içerik/yol/kişisel veri yok).
	 *
	 * @return array|null Geçerliyse bağlamın kendisi.
	 */
	public static function audit_context( $context ) {
		if ( ! is_array( $context ) || ! self::has_exact_keys( $context, array( 'batch_no', 'items' ) ) || ! is_int( $context['batch_no'] ) || $context['batch_no'] < 0
			|| ! is_array( $context['items'] ) || array_values( $context['items'] ) !== $context['items'] || array() === $context['items'] || count( $context['items'] ) > MaviBelge_Core_Import_Apply_Plan::MAX_BATCH_SIZE ) {
			return null;
		}
		foreach ( $context['items'] as $item ) {
			if ( ! is_array( $item ) || ! isset( $item['source_key'], $item['type'], $item['decision'], $item['target_id'], $item['attachment_id'], $item['sha256'] ) ) {
				return null;
			}
			$keys = 'create' === $item['decision'] ? array( 'source_key', 'type', 'decision', 'target_id', 'attachment_id', 'attachment', 'sha256' ) : array( 'source_key', 'type', 'decision', 'target_id', 'attachment_id', 'sha256' );
			if ( ! self::has_exact_keys( $item, $keys ) || ! is_string( $item['source_key'] ) || 1 !== preg_match( self::SOURCE_KEY_RE, $item['source_key'] ) || 'document' !== $item['type']
				|| ! in_array( $item['decision'], array( 'create', 'delete' ), true ) || ! is_int( $item['target_id'] ) || $item['target_id'] <= 0 || ! is_int( $item['attachment_id'] ) || $item['attachment_id'] <= 0
				|| ! is_string( $item['sha256'] ) || 1 !== preg_match( '/^[0-9a-f]{64}\z/', $item['sha256'] ) || ( isset( $item['attachment'] ) && ! in_array( $item['attachment'], array( 'created', 'reused' ), true ) ) ) {
				return null;
			}
		}
		return $context;
	}

	/* ------------------------------------------------------------------ *
	 * Önizleme
	 * ------------------------------------------------------------------ */

	/**
	 * SALT OKUNUR önizleme: her PDF, ilişkisi ve kararı. Hiçbir şey yazmaz.
	 *
	 * @return array{ok: bool, error_code: string|null, load_errors: string[], plan_digest: string|null, rows: array[], summary: array, rollback: array, version: string}
	 */
	public function preview() {
		$ctx = $this->context();
		if ( ! $ctx['ok'] ) {
			return self::failed( $ctx['error_code'], $ctx['errors'] );
		}
		return $this->finish_preview( $ctx, $this->classify_all( $ctx ) );
	}

	private function context() {
		$loaded = call_user_func( $this->manifestLoader );
		if ( ! is_array( $loaded ) || empty( $loaded['ok'] ) || ! is_array( $loaded['document'] ) ) {
			return array( 'ok' => false, 'error_code' => 'manifest_unavailable', 'errors' => is_array( $loaded ) && isset( $loaded['errors'] ) && is_array( $loaded['errors'] ) ? $loaded['errors'] : array() );
		}
		$errors = self::validate_manifest( $loaded['document'] );
		if ( array() !== $errors || ! isset( $loaded['digest'] ) || ! MaviBelge_Core_Import_Apply_Plan::is_digest( $loaded['digest'] ) ) {
			return array( 'ok' => false, 'error_code' => 'manifest_invalid', 'errors' => array_slice( $errors, 0, 10 ) );
		}
		return array( 'ok' => true, 'error_code' => null, 'errors' => array(), 'manifest' => $loaded['document'], 'digest' => $loaded['digest'], 'files_dir' => isset( $loaded['files_dir'] ) ? $loaded['files_dir'] : null );
	}

	private function classify_all( array $ctx ) {
		$rows = array();
		foreach ( $ctx['manifest']['records'] as $record ) {
			$rows[] = $this->classify( $ctx, $record );
		}
		return $rows;
	}

	private function classify( array $ctx, array $record ) {
		$row = array(
			'source_key'        => $record['source_key'],
			'title'             => $record['title'],
			'document_type'     => $record['document_type'],
			'document_number'   => $record['document_number'],
			'version'           => $record['version'],
			'scope_note'        => $record['scope_note'],
			'file_name'         => $record['file']['name'],
			'file_size'         => $record['file']['size'],
			'sha256'            => $record['file']['sha256'],
			'qualification_ids' => array(),
			'fee_ids'           => array(),
			'qualifications'    => array(),
			'target_id'         => null,
			'attachment'        => array( 'action' => null, 'id' => null ),
			'status'            => 'lookup_failed',
		);
		// Mevcut doküman (kaynak anahtarı).
		$existing = $this->store->find_ids_by_source_key( 'mb_dokuman', $record['source_key'] );
		if ( null === $existing ) {
			return $row;
		}
		if ( count( $existing ) > 1 ) {
			$row['status'] = 'duplicate_target';
			return $row;
		}
		if ( 1 === count( $existing ) ) {
			$sum              = $this->store->summary( $existing[0] );
			$row['target_id'] = $existing[0];
			if ( null === $sum ) {
				return $row;
			}
			$row['status'] = isset( $sum['import_sha256'] ) && $sum['import_sha256'] === $record['file']['sha256'] ? 'applied' : 'new_version_pending';
			return $row;
		}
		// Yeterlilikler (gerçek kayıt, kaynak anahtarıyla; uydurma kod/ilişki yok).
		foreach ( $record['qualification_source_keys'] as $key ) {
			$ids = $this->store->find_ids_by_source_key( 'mb_yeterlilik', $key );
			if ( null === $ids ) {
				return $row;
			}
			if ( 1 !== count( $ids ) ) {
				$row['status'] = array() === $ids ? 'qualification_missing' : 'duplicate_target';
				return $row;
			}
			$sum                     = $this->store->summary( $ids[0] );
			$row['qualification_ids'][] = $ids[0];
			$row['qualifications'][]    = array( 'id' => $ids[0], 'source_key' => $key, 'title' => null === $sum ? '' : $sum['title'], 'status' => null === $sum ? '' : $sum['status'] );
		}
		foreach ( $record['fee_source_keys'] as $key ) {
			$ids = $this->store->find_ids_by_source_key( 'mb_ucret', $key );
			if ( null === $ids ) {
				return $row;
			}
			if ( 1 !== count( $ids ) ) {
				$row['status'] = array() === $ids ? 'fee_missing' : 'duplicate_target';
				return $row;
			}
			$sum = $this->store->summary( $ids[0] );
			if ( null === $sum || ! in_array( (int) $sum['qualification_id'], $row['qualification_ids'], true ) ) {
				$row['status'] = 'fee_not_related';
				return $row;
			}
			$row['fee_ids'][] = $ids[0];
		}
		$sameTitle = $this->store->find_documents_by_title( $record['title'] );
		if ( null === $sameTitle ) {
			return $row;
		}
		if ( array() !== $sameTitle ) {
			$row['status'] = 'title_conflict';
			return $row;
		}
		$file = self::verify_package_file( $ctx['files_dir'], $record['file'] );
		if ( ! $file['ok'] ) {
			$row['status'] = $file['status'];
			return $row;
		}
		$reuse = $this->store->find_pdf_attachments_by_sha( $record['file']['sha256'], $record['file']['size'] );
		if ( null === $reuse ) {
			return $row;
		}
		$row['attachment'] = array() === $reuse ? array( 'action' => 'create', 'id' => null ) : array( 'action' => 'reuse', 'id' => $reuse[0] );
		$row['status']     = 'ready';
		return $row;
	}

	private function finish_preview( array $ctx, array $rows ) {
		$summary    = array( 'total' => 0, 'by_status' => array(), 'blocked' => 0, 'ready' => 0, 'applied' => 0, 'skipped' => 0, 'reuse_attachments' => 0 );
		$digestRows = array();
		foreach ( $rows as $row ) {
			++$summary['total'];
			$summary['by_status'][ $row['status'] ] = isset( $summary['by_status'][ $row['status'] ] ) ? $summary['by_status'][ $row['status'] ] + 1 : 1;
			if ( in_array( $row['status'], self::BLOCKER_STATUSES, true ) ) {
				++$summary['blocked'];
			} elseif ( 'ready' === $row['status'] ) {
				++$summary['ready'];
				if ( 'reuse' === $row['attachment']['action'] ) {
					++$summary['reuse_attachments'];
				}
			} elseif ( 'applied' === $row['status'] ) {
				++$summary['applied'];
			} else {
				++$summary['skipped'];
			}
			$digestRows[] = array( $row['source_key'], $row['status'], $row['target_id'], $row['sha256'], $row['qualification_ids'], $row['fee_ids'], $row['attachment']['action'], $row['attachment']['id'] );
		}
		ksort( $summary['by_status'] );
		try {
			$digest = MaviBelge_Core_Import_Hash::hash( array( 'schema' => self::PLAN_SCHEMA, 'version' => self::IMPORT_VERSION, 'manifest' => $ctx['digest'], 'rows' => $digestRows ) );
		} catch ( InvalidArgumentException $e ) {
			return self::failed( 'plan_not_available' );
		}
		return array(
			'ok'          => true,
			'error_code'  => null,
			'load_errors' => array(),
			'plan_digest' => $digest,
			'rows'        => $rows,
			'summary'     => $summary,
			'rollback'    => $this->rollback_view(),
			'version'     => self::IMPORT_VERSION,
		);
	}

	/* ------------------------------------------------------------------ *
	 * Uygula / geri al (kilit + kapılar)
	 * ------------------------------------------------------------------ */

	/** @return array{ok: bool, status: string, error_code: string|null, processed: int, plan_digest: string|null} */
	public function apply_import( $confirmDigest ) {
		return $this->guarded( $confirmDigest, 'apply' );
	}

	/** @return array{ok: bool, status: string, error_code: string|null, processed: int, plan_digest: string|null} */
	public function rollback_import( $confirmDigest ) {
		return $this->guarded( $confirmDigest, 'rollback' );
	}

	private function guarded( $confirmDigest, $mode ) {
		if ( ! MaviBelge_Core_Import_Apply_Plan::is_digest( $confirmDigest ) ) {
			return self::result( false, 'rejected', 'invalid_confirmation', 0, null );
		}
		$preflight = $this->tx->preflight();
		if ( ! is_array( $preflight ) || true !== $preflight['ok'] || ! $this->audit->ready() ) {
			return self::result( false, 'rejected', 'infrastructure_unavailable', 0, $confirmDigest );
		}
		if ( ! $this->runStore->acquire_lock() ) {
			return self::result( false, 'rejected', 'locked', 0, $confirmDigest );
		}
		try {
			if ( ! empty( $this->runStore->find_runs_in_status( MaviBelge_Core_Import_Run_State::BLOCKS_NEW_APPLY ) ) ) {
				return self::result( false, 'rejected', 'unresolved_run_exists', 0, $confirmDigest );
			}
			return 'apply' === $mode ? $this->run_apply( $confirmDigest ) : $this->run_rollback( $confirmDigest );
		} finally {
			$this->runStore->release_lock();
		}
	}

	private function run_apply( $confirmDigest ) {
		$ctx = $this->context();
		if ( ! $ctx['ok'] ) {
			return self::result( false, 'rejected', $ctx['error_code'], 0, $confirmDigest );
		}
		$pv = $this->finish_preview( $ctx, $this->classify_all( $ctx ) );
		if ( ! $pv['ok'] ) {
			return self::result( false, 'rejected', $pv['error_code'], 0, $confirmDigest );
		}
		if ( $pv['plan_digest'] !== $confirmDigest ) {
			return self::result( false, 'rejected', 'confirmation_mismatch', 0, $confirmDigest );
		}
		if ( $pv['summary']['blocked'] > 0 ) {
			return self::result( false, 'rejected', 'blocked_rows', 0, $confirmDigest );
		}
		if ( 0 === $pv['summary']['ready'] ) {
			return self::result( true, 'completed', null, 0, $confirmDigest ); // İkinci çalıştırma: no-op.
		}
		$state = $this->store->get_state();
		if ( null !== $state && ! self::valid_state( $state ) ) {
			return self::result( false, 'rejected', 'state_unreadable', 0, $confirmDigest );
		}
		if ( true !== $this->tx->begin() ) {
			return self::result( false, 'failed', 'transaction_begin_failed', 0, $confirmDigest );
		}
		if ( true !== $this->store->begin_side_effect_scope() ) {
			$this->tx->rollback();
			return self::result( false, 'failed', 'side_effect_scope_failed', 0, $confirmDigest );
		}
		$items   = array();
		$audit   = array();
		$created = array(); // sha => yeni ek kimliği (aynı çalıştırmada aynı PDF ikinci kez kopyalanmaz).
		$error   = null;
		foreach ( $pv['rows'] as $row ) {
			if ( 'ready' !== $row['status'] ) {
				continue;
			}
			$res = $this->apply_row( $ctx, $row, $created );
			if ( ! $res['ok'] ) {
				$error = $res['error'];
				break;
			}
			$items[] = $res['item'];
			$audit[] = $res['audit'];
		}
		if ( null === $error ) {
			$applies   = null === $state ? array() : $state['applies'];
			$applies[] = array( 'plan_digest' => $confirmDigest, 'items' => $items );
			if ( true !== $this->store->put_state( array( 'schema' => self::STATE_SCHEMA, 'version' => self::IMPORT_VERSION, 'applies' => $applies ) ) ) {
				$error = 'state_write_failed';
			}
		}
		if ( null === $error ) {
			foreach ( array_chunk( $audit, MaviBelge_Core_Import_Apply_Plan::MAX_BATCH_SIZE ) as $i => $chunk ) {
				if ( true !== $this->audit->record( MaviBelge_Core_Audit_Log::EVENT_IMPORT_DOCUMENTS_APPLIED, 0, array( 'batch_no' => $i, 'items' => $chunk ) ) ) {
					$error = 'audit_failed';
					break;
				}
			}
		}
		if ( null === $error && true !== $this->tx->commit() ) {
			$error = 'commit_failed';
		}
		if ( null !== $error ) {
			$rolledBack = true === $this->tx->rollback();
			$comp       = $this->store->compensate_side_effect_scope( $rolledBack );
			if ( ! $rolledBack ) {
				return self::result( false, 'failed', 'transaction_rollback_failed', 0, $confirmDigest );
			}
			return self::result( false, 'failed', is_array( $comp ) && ! empty( $comp['ok'] ) ? $error : 'side_effect_compensation_failed', 0, $confirmDigest );
		}
		$this->store->commit_side_effect_scope();
		$this->bump_cache();
		return self::result( true, 'completed', null, count( $items ), $confirmDigest );
	}

	/** Tek satır: TOCTOU yeniden sınıflandırma -> ek (yeniden kullan / oluştur) -> taslak doküman -> katı readback. */
	private function apply_row( array $ctx, array $row, array &$created ) {
		$fail   = function ( $code ) {
			return array( 'ok' => false, 'error' => $code );
		};
		$record = null;
		foreach ( $ctx['manifest']['records'] as $r ) {
			if ( $r['source_key'] === $row['source_key'] ) {
				$record = $r;
				break;
			}
		}
		if ( null === $record ) {
			return $fail( 'toctou_drift' );
		}
		$again = $this->classify( $ctx, $record );
		$sha   = $record['file']['sha256'];
		if ( 'ready' !== $again['status'] || $again['qualification_ids'] !== $row['qualification_ids'] || $again['fee_ids'] !== $row['fee_ids'] ) {
			return $fail( 'toctou_drift' );
		}
		// Bu çalıştırmada az önce oluşturulan ek, sonraki sınıflandırmada "reuse" görünür: plan ile birlikte kabul edilir.
		if ( $again['attachment'] !== $row['attachment'] && ! ( isset( $created[ $sha ] ) && 'reuse' === $again['attachment']['action'] && $again['attachment']['id'] === $created[ $sha ] ) ) {
			return $fail( 'toctou_drift' );
		}
		$attCreated = false;
		if ( 'reuse' === $row['attachment']['action'] ) {
			$attId = $row['attachment']['id'];
		} elseif ( isset( $created[ $sha ] ) ) {
			$attId = $created[ $sha ];
		} else {
			$file = self::verify_package_file( $ctx['files_dir'], $record['file'] );
			if ( ! $file['ok'] ) {
				return $fail( 'file_changed' );
			}
			$attId = $this->store->create_pdf_attachment( $file['path'], $record['file']['name'], $sha, $record['title'] );
			if ( ! is_int( $attId ) || $attId <= 0 ) {
				return $fail( is_string( $attId ) ? $attId : 'attachment_create_failed' );
			}
			$created[ $sha ] = $attId;
			$attCreated      = true;
		}
		$fields = array(
			'title'             => $record['title'],
			'attachment_id'     => $attId,
			'document_type'     => $record['document_type'],
			'document_number'   => $record['document_number'],
			'version'           => $record['version'],
			'scope_note'        => $record['scope_note'],
			'qualification_ids' => $row['qualification_ids'],
			'fee_ids'           => $row['fee_ids'],
			'source_key'        => $record['source_key'],
			'sha256'            => $sha,
			'import_version'    => self::IMPORT_VERSION,
		);
		$docId = $this->store->create_document( $fields );
		if ( ! is_int( $docId ) || $docId <= 0 ) {
			return $fail( is_string( $docId ) ? $docId : 'document_create_failed' );
		}
		$sum = $this->store->summary( $docId );
		$fp  = $this->store->document_fingerprint( $docId );
		$ids = $this->store->find_ids_by_source_key( 'mb_dokuman', $record['source_key'] );
		if ( null === $sum || 'draft' !== $sum['status'] || $sha !== $sum['import_sha256'] || null === $fp || array( $docId ) !== $ids ) {
			return $fail( 'readback_mismatch' );
		}
		return array(
			'ok'    => true,
			'item'  => array( 'source_key' => $record['source_key'], 'document_id' => $docId, 'attachment_id' => $attId, 'attachment_created' => $attCreated, 'sha256' => $sha, 'fingerprint' => $fp ),
			'audit' => array( 'source_key' => $record['source_key'], 'type' => 'document', 'decision' => 'create', 'target_id' => $docId, 'attachment_id' => $attId, 'attachment' => $attCreated ? 'created' : 'reused', 'sha256' => $sha ),
		);
	}

	/* ------------------------------------------------------------------ *
	 * Geri alma (YALNIZ son uygulama)
	 * ------------------------------------------------------------------ */

	private function rollback_view() {
		$state = $this->store->get_state();
		if ( ! self::valid_state( $state ) || array() === $state['applies'] ) {
			return array( 'available' => false, 'rollback_digest' => null, 'rows' => array(), 'blocked' => 0 );
		}
		$last    = $state['applies'][ count( $state['applies'] ) - 1 ];
		$rows    = array();
		$blocked = 0;
		foreach ( $last['items'] as $item ) {
			$status = $this->rollback_status( $item );
			if ( 'restorable' !== $status ) {
				++$blocked;
			}
			$rows[] = array( 'source_key' => $item['source_key'], 'document_id' => $item['document_id'], 'attachment_id' => $item['attachment_id'], 'attachment_created' => $item['attachment_created'], 'status' => $status );
		}
		try {
			$digest = MaviBelge_Core_Import_Hash::hash( array( 'schema' => self::ROLLBACK_SCHEMA, 'applied' => $last['plan_digest'], 'rows' => $rows ) );
		} catch ( InvalidArgumentException $e ) {
			return array( 'available' => false, 'rollback_digest' => null, 'rows' => array(), 'blocked' => 0 );
		}
		return array( 'available' => true, 'rollback_digest' => $digest, 'rows' => $rows, 'blocked' => $blocked, 'applied_digest' => $last['plan_digest'] );
	}

	/** restorable | not_found | changed_since_apply */
	private function rollback_status( array $item ) {
		$sum = $this->store->summary( $item['document_id'] );
		if ( null === $sum || 'mb_dokuman' !== $sum['post_type'] ) {
			return 'not_found';
		}
		if ( $this->store->document_fingerprint( $item['document_id'] ) !== $item['fingerprint'] ) {
			return 'changed_since_apply';
		}
		return 'restorable';
	}

	private function run_rollback( $confirmDigest ) {
		$view = $this->rollback_view();
		if ( ! $view['available'] ) {
			return self::result( false, 'rejected', 'nothing_to_rollback', 0, $confirmDigest );
		}
		if ( $view['rollback_digest'] !== $confirmDigest ) {
			return self::result( false, 'rejected', 'confirmation_mismatch', 0, $confirmDigest );
		}
		if ( $view['blocked'] > 0 ) {
			return self::result( false, 'rejected', 'changed_since_apply', 0, $confirmDigest );
		}
		$state = $this->store->get_state();
		$last  = array_pop( $state['applies'] );
		if ( true !== $this->tx->begin() ) {
			return self::result( false, 'failed', 'transaction_begin_failed', 0, $confirmDigest );
		}
		$error = null;
		$audit = array();
		foreach ( array_reverse( $last['items'] ) as $item ) {
			if ( true !== $this->store->delete_document( $item['document_id'] ) || null !== $this->store->summary( $item['document_id'] ) ) {
				$error = 'delete_failed';
				break;
			}
			$audit[] = array( 'source_key' => $item['source_key'], 'type' => 'document', 'decision' => 'delete', 'target_id' => $item['document_id'], 'attachment_id' => $item['attachment_id'], 'sha256' => $item['sha256'] );
		}
		if ( null === $error && true !== $this->store->put_state( array() === $state['applies'] ? null : $state ) ) {
			$error = 'state_write_failed';
		}
		if ( null === $error ) {
			foreach ( array_chunk( $audit, MaviBelge_Core_Import_Apply_Plan::MAX_BATCH_SIZE ) as $i => $chunk ) {
				if ( true !== $this->audit->record( MaviBelge_Core_Audit_Log::EVENT_IMPORT_DOCUMENTS_ROLLED_BACK, 0, array( 'batch_no' => $i, 'items' => $chunk ) ) ) {
					$error = 'audit_failed';
					break;
				}
			}
		}
		if ( null === $error && true !== $this->tx->commit() ) {
			$error = 'commit_failed';
		}
		if ( null !== $error ) {
			$rolledBack = true === $this->tx->rollback();
			return self::result( false, 'failed', $rolledBack ? $error : 'transaction_rollback_failed', 0, $confirmDigest );
		}
		// Dosya silme geri döndürülemez: DB commit'inden SONRA ve yalnız bu uygulamanın oluşturduğu, artık hiçbir dokümanın
		// kullanmadığı ekler için. Başarısızlık veriyi bozmaz (ek medya kitaplığında kalır) ve sonuçta raporlanır.
		$kept = 0;
		$done = array();
		foreach ( $last['items'] as $item ) {
			if ( ! $item['attachment_created'] || isset( $done[ $item['attachment_id'] ] ) ) {
				continue;
			}
			$done[ $item['attachment_id'] ] = true;
			if ( 0 !== $this->store->attachment_reference_count( $item['attachment_id'] ) || true !== $this->store->delete_created_attachment( $item['attachment_id'], $item['sha256'] ) ) {
				++$kept;
			}
		}
		$this->bump_cache();
		$result = self::result( true, 'completed', null, count( $last['items'] ), $confirmDigest );
		$result['attachments_kept'] = $kept;
		return $result;
	}

	/* ------------------------------------------------------------------ *
	 * Yardımcılar
	 * ------------------------------------------------------------------ */

	private static function valid_state( $state ) {
		if ( ! is_array( $state ) || ! isset( $state['schema'], $state['version'], $state['applies'] ) || self::STATE_SCHEMA !== $state['schema'] || ! is_array( $state['applies'] ) ) {
			return false;
		}
		foreach ( $state['applies'] as $apply ) {
			if ( ! is_array( $apply ) || ! isset( $apply['plan_digest'], $apply['items'] ) || ! is_array( $apply['items'] ) ) {
				return false;
			}
			foreach ( $apply['items'] as $item ) {
				if ( ! is_array( $item ) || ! isset( $item['source_key'], $item['document_id'], $item['attachment_id'], $item['sha256'], $item['fingerprint'] ) || ! array_key_exists( 'attachment_created', $item )
					|| ! is_int( $item['document_id'] ) || ! is_int( $item['attachment_id'] ) || ! is_bool( $item['attachment_created'] ) ) {
					return false;
				}
			}
		}
		return true;
	}

	private function bump_cache() {
		if ( null !== $this->cacheBump ) {
			call_user_func( $this->cacheBump );
		}
	}

	private static function safe_text( $value, $max ) {
		return is_string( $value ) && strlen( $value ) <= $max * 4 && ( function_exists( 'mb_strlen' ) ? mb_strlen( $value, 'UTF-8' ) : strlen( $value ) ) <= $max && 1 !== preg_match( '/[\x00-\x1f<>]/', $value ) && 1 === preg_match( '//u', $value );
	}

	private static function string_list( $value, $pattern ) {
		if ( ! is_array( $value ) || array_values( $value ) !== $value ) {
			return false;
		}
		foreach ( $value as $v ) {
			if ( ! is_string( $v ) || 1 !== preg_match( $pattern, $v ) ) {
				return false;
			}
		}
		return count( array_unique( $value ) ) === count( $value );
	}

	private static function has_exact_keys( array $arr, array $keys ) {
		$given = array_map( 'strval', array_keys( $arr ) );
		sort( $given, SORT_STRING );
		sort( $keys, SORT_STRING );
		return $given === $keys;
	}

	private static function failed( $code, array $errors = array() ) {
		$safe = array();
		foreach ( $errors as $e ) {
			if ( is_string( $e ) && count( $safe ) < 10 ) {
				$safe[] = $e;
			}
		}
		return array( 'ok' => false, 'error_code' => $code, 'load_errors' => $safe, 'plan_digest' => null, 'rows' => array(), 'summary' => array( 'total' => 0, 'by_status' => array(), 'blocked' => 0, 'ready' => 0, 'applied' => 0, 'skipped' => 0, 'reuse_attachments' => 0 ), 'rollback' => array( 'available' => false, 'rollback_digest' => null, 'rows' => array(), 'blocked' => 0 ), 'version' => self::IMPORT_VERSION );
	}

	private static function result( $ok, $status, $errorCode, $processed, $digest ) {
		return array( 'ok' => $ok, 'status' => $status, 'error_code' => $errorCode, 'processed' => $processed, 'plan_digest' => $digest );
	}
}
