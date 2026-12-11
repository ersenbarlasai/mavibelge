<?php
/**
 * 2026-12-10 — meslek PDF belgeleri aktarımı (MaviBelge_Core_Import_Document_Import): manifest doğrulaması (GERÇEK manifest
 * dahil), paket dosyası doğrulaması, önizlemenin yazmaması, taslak aktarım, SHA-256 ile medya yeniden kullanımı, ikinci
 * çalıştırmanın no-op olması, yönetici düzenlemelerinin ezilmemesi, yeni sürümün üzerine yazılmaması, hata enjeksiyonunda
 * transaction + dosya telafisi, yalnız son aktarımın değişmemiş kayıtlarının geri alınması ve paylaşılan medyanın korunması.
 *
 * WordPress davranışı (gerçek wp_insert_attachment, uploads, wp_delete_attachment) tools/runtime-test/occupation-documents.sh
 * ile izole WordPress'te ayrıca sınanır; burada bellek içi depo aynı sözleşmeyi uygular.
 */

$DI      = 'MaviBelge_Core_Import_Document_Import';
$di_data = dirname( __DIR__, 5 ) . '/data';

/** Bellek içi belge deposu: yazılar/ekler dünyanın transaction'lı post tablosunda; dosyalar ($w->files) transaction DIŞI. */
class MB_DI_Fake_Store implements MaviBelge_Core_Import_Document_Store {
	private $w;
	private $journal = null;
	/** Hata enjeksiyonu: N. create_document çağrısı başarısız olur (1 tabanlı; null = kapalı). */
	public $failDocumentAt = null;
	private $documentCalls = 0;

	public function __construct( MB_Fake_World $world ) {
		$this->w = $world;
	}

	public function add_post( $type, $status, $title, array $meta ) {
		$id                   = $this->w->nextId++;
		$this->w->posts[ $id ] = array( 'post_type' => $type, 'post_status' => $status, 'post_title' => $title, 'post_content' => '', 'meta' => $meta );
		return $id;
	}

	public function find_ids_by_source_key( $postType, $sourceKey ) {
		$out = array();
		foreach ( $this->w->posts as $id => $p ) {
			if ( $p['post_type'] === $postType && 'trash' !== $p['post_status'] && isset( $p['meta']['_mb_import_source_key'] ) && $p['meta']['_mb_import_source_key'] === $sourceKey ) {
				$out[] = $id;
			}
		}
		return $out;
	}

	public function summary( $postId ) {
		if ( ! isset( $this->w->posts[ $postId ] ) || ! in_array( $this->w->posts[ $postId ]['post_type'], array( 'mb_yeterlilik', 'mb_ucret', 'mb_dokuman' ), true ) ) {
			return null;
		}
		$p = $this->w->posts[ $postId ];
		return array(
			'post_type'        => $p['post_type'],
			'status'           => $p['post_status'],
			'title'            => $p['post_title'],
			'import_sha256'    => 'mb_dokuman' === $p['post_type'] ? ( isset( $p['meta']['_mb_import_document_sha256'] ) ? $p['meta']['_mb_import_document_sha256'] : '' ) : null,
			'qualification_id' => 'mb_ucret' === $p['post_type'] ? ( isset( $p['meta']['_mb_qualification_id'] ) ? (int) $p['meta']['_mb_qualification_id'] : 0 ) : null,
		);
	}

	public function find_documents_by_title( $title ) {
		$out = array();
		foreach ( $this->w->posts as $id => $p ) {
			if ( 'mb_dokuman' === $p['post_type'] && 'trash' !== $p['post_status'] && $p['post_title'] === $title ) {
				$out[] = $id;
			}
		}
		return $out;
	}

	public function find_pdf_attachments_by_sha( $sha256, $size ) {
		$out = array();
		foreach ( $this->w->posts as $id => $p ) {
			if ( 'attachment' === $p['post_type'] && 'application/pdf' === $p['meta']['mime'] && isset( $this->w->files[ $p['meta']['file'] ] ) && $this->w->files[ $p['meta']['file'] ] === $sha256 ) {
				$out[] = $id;
			}
		}
		return $out;
	}

	public function document_fingerprint( $postId ) {
		if ( ! isset( $this->w->posts[ $postId ] ) || 'mb_dokuman' !== $this->w->posts[ $postId ]['post_type'] ) {
			return null;
		}
		$p = $this->w->posts[ $postId ];
		ksort( $p['meta'] );
		return hash( 'sha256', json_encode( array( $p['post_title'], $p['post_status'], $p['post_content'], $p['meta'] ) ) );
	}

	public function attachment_reference_count( $attachmentId ) {
		$n = 0;
		foreach ( $this->w->posts as $p ) {
			if ( 'mb_dokuman' === $p['post_type'] && isset( $p['meta']['_mb_attachment_id'] ) && (int) $p['meta']['_mb_attachment_id'] === $attachmentId ) {
				++$n;
			}
		}
		return $n;
	}

	public function create_pdf_attachment( $sourcePath, $fileName, $sha256, $title ) {
		if ( hash_file( 'sha256', $sourcePath ) !== $sha256 ) {
			return 'package_file_changed';
		}
		$name = $fileName;
		$i    = 1;
		while ( isset( $this->w->files[ $name ] ) ) {
			$name = preg_replace( '/\.pdf\z/', '-' . $i++ . '.pdf', $fileName );
		}
		$this->w->files[ $name ] = $sha256; // Fiziksel dosya: DB rollback ile geri alınmaz.
		if ( null !== $this->journal ) {
			$this->journal[] = $name;
		}
		return $this->add_post( 'attachment', 'inherit', $title, array( 'mime' => 'application/pdf', 'file' => $name, '_mb_document_sha256' => $sha256 ) );
	}

	public function create_document( array $f ) {
		++$this->documentCalls;
		if ( null !== $this->failDocumentAt && $this->documentCalls === $this->failDocumentAt ) {
			return 'document_insert_failed';
		}
		$meta = array(
			'_mb_attachment_id'             => $f['attachment_id'],
			'_mb_document_type'             => $f['document_type'],
			'_mb_record_status'             => 'active',
			'_mb_related_qualification_ids' => $f['qualification_ids'],
			'_mb_import_source_key'         => $f['source_key'],
			'_mb_import_document_sha256'    => $f['sha256'],
			'_mb_import_document_version'   => $f['import_version'],
		);
		foreach ( array( 'document_number' => '_mb_document_number', 'version' => '_mb_document_version', 'scope_note' => '_mb_scope_note' ) as $k => $m ) {
			if ( '' !== $f[ $k ] ) {
				$meta[ $m ] = $f[ $k ];
			}
		}
		if ( array() !== $f['fee_ids'] ) {
			$meta['_mb_related_fee_ids'] = $f['fee_ids'];
		}
		return $this->add_post( 'mb_dokuman', 'draft', $f['title'], $meta );
	}

	public function delete_document( $postId ) {
		if ( ! isset( $this->w->posts[ $postId ] ) || 'mb_dokuman' !== $this->w->posts[ $postId ]['post_type'] ) {
			return false;
		}
		unset( $this->w->posts[ $postId ] );
		return true;
	}

	public function delete_created_attachment( $attachmentId, $sha256 ) {
		if ( ! isset( $this->w->posts[ $attachmentId ] ) || 'attachment' !== $this->w->posts[ $attachmentId ]['post_type'] || $this->w->posts[ $attachmentId ]['meta']['_mb_document_sha256'] !== $sha256 || 0 !== $this->attachment_reference_count( $attachmentId ) ) {
			return false;
		}
		unset( $this->w->files[ $this->w->posts[ $attachmentId ]['meta']['file'] ], $this->w->posts[ $attachmentId ] );
		return true;
	}

	public function begin_side_effect_scope() {
		if ( null !== $this->journal ) {
			return false;
		}
		$this->journal = array();
		return true;
	}

	public function commit_side_effect_scope() {
		$this->journal = null;
		return true;
	}

	public function compensate_side_effect_scope( $dbRolledBack ) {
		$journal       = (array) $this->journal;
		$this->journal = null;
		if ( true !== $dbRolledBack ) {
			return array( 'ok' => array() === $journal, 'removed' => 0, 'error' => array() === $journal ? null : 'compensation_skipped_db_rollback_failed' );
		}
		$removed = 0;
		foreach ( $journal as $name ) {
			foreach ( $this->w->posts as $p ) {
				if ( 'attachment' === $p['post_type'] && $p['meta']['file'] === $name ) {
					return array( 'ok' => false, 'removed' => $removed, 'error' => 'side_effect_file_referenced' );
				}
			}
			unset( $this->w->files[ $name ] );
			++$removed;
		}
		return array( 'ok' => true, 'removed' => $removed, 'error' => null );
	}

	public function get_state() {
		return isset( $this->w->options['doc_import_state'] ) ? $this->w->options['doc_import_state'] : null;
	}

	public function put_state( $state ) {
		if ( null === $state ) {
			unset( $this->w->options['doc_import_state'] );
		} else {
			$this->w->options['doc_import_state'] = $state;
		}
		return true;
	}
}

/** Gerçek WP sink'iyle aynı ayrım: belge olayları belge bağlam doğrulayıcısından geçer. */
class MB_DI_Audit implements MaviBelge_Core_Import_Audit_Sink {
	private $w;
	public $fail = false;

	public function __construct( MB_Fake_World $world ) {
		$this->w = $world;
	}

	public function ready() {
		return true;
	}

	public function record( $event, $runId, array $context ) {
		$ctx = in_array( $event, array( MaviBelge_Core_Audit_Log::EVENT_IMPORT_DOCUMENTS_APPLIED, MaviBelge_Core_Audit_Log::EVENT_IMPORT_DOCUMENTS_ROLLED_BACK ), true )
			? MaviBelge_Core_Import_Document_Import::audit_context( $context ) : null;
		if ( $this->fail || null === $ctx || 0 !== $runId ) {
			return false;
		}
		$this->w->audit[] = array( 'event' => $event, 'run_id' => $runId, 'context' => $ctx );
		return true;
	}
}

/* ---------------------------------------------------------------- GERÇEK manifest */

$di_real = json_decode( (string) file_get_contents( $di_data . '/documents/occupation-documents.manifest.json' ), true );
$di_quals = json_decode( (string) file_get_contents( $di_data . '/content/qualifications.manifest.json' ), true );
$di_fees  = json_decode( (string) file_get_contents( $di_data . '/content/fees.manifest.json' ), true );
$di_qkeys = array();
foreach ( $di_quals['records'] as $q ) {
	$di_qkeys[ $q['source_key'] ] = true;
}
$di_fee_q = array();
foreach ( $di_fees['records'] as $f ) {
	$di_fee_q[ $f['source_key'] ] = $f['qualification_source_key'];
}
$di_real_refs_ok = true;
foreach ( $di_real['records'] as $r ) {
	foreach ( $r['qualification_source_keys'] as $k ) {
		$di_real_refs_ok = $di_real_refs_ok && isset( $di_qkeys[ $k ] ) && 0 === strpos( substr( $r['source_key'], 9 ), substr( $k, 14, 10 ) );
	}
	foreach ( $r['fee_source_keys'] as $k ) {
		$di_real_refs_ok = $di_real_refs_ok && isset( $di_fee_q[ $k ] ) && in_array( $di_fee_q[ $k ], $r['qualification_source_keys'], true );
	}
}
mb_test( 'Belge manifesti (GERÇEK): PHP kapalı doğrulaması Node üretimini kabul eder; 68 kayıt; hepsi doğrulandı + taslak + güncellik onayı bekliyor',
	array() === $DI::validate_manifest( $di_real ) && 68 === $di_real['count'] && 68 === count( $di_real['records'] ) );
mb_test( 'Belge manifesti (GERÇEK): her yeterlilik anahtarı katalogda var ve belge koduyla aynı; her kapsam tarifesi o yeterliliğe bağlı', $di_real_refs_ok );
$di_mv = array_values( array_filter( $di_real['records'], function ( $r ) {
	return 'document:12UY0061-3:inceleme-talimati' === $r['source_key'];
} ) );
mb_test( 'Belge manifesti (GERÇEK): Mobil Vinç MHC/Gemi/Sahil talimatı YALNIZ MHC tarifesine daraltılmış (İş Makineleri grubu tarifesine değil)',
	1 === count( $di_mv ) && array( 'fee:is-makineleri:3:mobil-vinc-operatoru-mhc-sahil-ve-gemi-vinci' ) === $di_mv[0]['fee_source_keys'] && '' !== $di_mv[0]['scope_note'] );
$di_no_bad = true;
foreach ( $di_real['records'] as $r ) {
	$di_no_bad = $di_no_bad && false === strpos( $r['file']['name'], 'BP-01' ) && false === stripos( $r['file']['name'], 'KVO' ) && false === stripos( $r['file']['name'], 'tarafsizlik' );
}
mb_test( 'Belge manifesti (GERÇEK): başka kuruluşun belgesi (BP-01), katalog dışı kod (KVO) ve kişisel beyan PDF\'i YOK', $di_no_bad );

/* ---------------------------------------------------------------- saf doğrulama (bozuk manifestler) */

$di_base = $di_real['records'][0];
$di_mut  = function ( callable $fn ) use ( $di_real ) {
	$doc = $di_real;
	$fn( $doc );
	return $doc;
};
$di_bad_cases = array(
	'fazla üst alan'                => $di_mut( function ( &$d ) { $d['extra'] = 1; } ),
	'fazla kayıt alanı'             => $di_mut( function ( &$d ) { $d['records'][0]['url'] = 'x'; } ),
	'eksik kanıt alanı'             => $di_mut( function ( &$d ) { unset( $d['records'][0]['evidence']['old_page_ids'] ); } ),
	'inceleme gerekli güven'        => $di_mut( function ( &$d ) { $d['records'][0]['evidence']['confidence'] = 'inceleme_gerekli'; } ),
	'eşleşmedi güven'               => $di_mut( function ( &$d ) { $d['records'][0]['evidence']['confidence'] = 'eslesmedi'; } ),
	'yayın planı'                   => $di_mut( function ( &$d ) { $d['records'][0]['planned_record_status'] = 'publish'; } ),
	'güncellik onaylı iddiası'      => $di_mut( function ( &$d ) { $d['records'][0]['currency_approval'] = 'approved'; } ),
	'yinelenen source_key'          => $di_mut( function ( &$d ) { $d['records'][1]['source_key'] = $d['records'][0]['source_key']; } ),
	'yinelenen SHA'                 => $di_mut( function ( &$d ) { $d['records'][1]['file']['sha256'] = $d['records'][0]['file']['sha256']; } ),
	'yinelenen dosya adı (büyük/küçük)' => $di_mut( function ( &$d ) { $d['records'][1]['file']['name'] = strtoupper( substr( $d['records'][0]['file']['name'], 0, -4 ) ) . '.pdf'; } ),
	'dosya adında yol'              => $di_mut( function ( &$d ) { $d['records'][0]['file']['name'] = '../x.pdf'; } ),
	'PDF olmayan uzantı'            => $di_mut( function ( &$d ) { $d['records'][0]['file']['name'] = 'x.php'; } ),
	'boyut sınırı aşımı'            => $di_mut( function ( &$d ) { $d['records'][0]['file']['size'] = 20971521; } ),
	'özgün yol geçişi'              => $di_mut( function ( &$d ) { $d['records'][0]['file']['original_uploads_path'] = '../../wp-config.php'; } ),
	'uydurma kod biçimi'            => $di_mut( function ( &$d ) { $d['records'][0]['source_key'] = 'document:12UY069-3:inceleme-formu'; } ),
	'tür source_key ile uyuşmuyor'  => $di_mut( function ( &$d ) { $d['records'][0]['document_type'] = 'inceleme_talimati'; } ),
	'genel tür (meslek belgesi değil)' => $di_mut( function ( &$d ) { $d['records'][0]['document_type'] = 'genel'; } ),
	'kapsam notu olmadan tarife'    => $di_mut( function ( &$d ) { $d['records'][0]['fee_source_keys'] = array( 'fee:makine:3:x' ); } ),
	'boş yeterlilik listesi'        => $di_mut( function ( &$d ) { $d['records'][0]['qualification_source_keys'] = array(); } ),
	'başlıkta HTML'                 => $di_mut( function ( &$d ) { $d['records'][0]['title'] = '<script>x</script>'; } ),
	'count tutarsız'                => $di_mut( function ( &$d ) { $d['count'] = 67; } ),
	'şema sürümü'                   => $di_mut( function ( &$d ) { $d['schema_version'] = '2.0.0'; } ),
);
foreach ( $di_bad_cases as $label => $doc ) {
	mb_test( 'Belge manifesti reddi: ' . $label, array() !== $DI::validate_manifest( $doc ) );
}

/* ---------------------------------------------------------------- fikstür: sentetik PDF paketi */

$di_tmp = sys_get_temp_dir() . '/mb6b2_docs_' . getmypid() . '_' . mt_rand( 1000, 9999 );
mkdir( $di_tmp . '/content', 0777, true );
mkdir( $di_tmp . '/documents/files', 0777, true );
$di_pdf = function ( $n ) {
	return "%PDF-1.4\n% sentetik test belgesi " . $n . "\n1 0 obj << >> endobj\n%%EOF\n";
};
$di_rec = function ( $code, $kind, $level, $name, $fileName, $body, array $fees = array(), $scope = '' ) {
	return array(
		'source_key'                => 'document:' . $code . ':' . str_replace( '_', '-', $kind ),
		'title'                     => $name . ' Seviye ' . $level . ' — Test Belgesi ' . $kind,
		'document_type'             => $kind,
		'document_number'           => 'inceleme_formu' === $kind ? 'F76' : 'T50',
		'version'                   => 'inceleme_formu' === $kind ? 'Rev.00 / 20.05.2019' : '',
		'scope_note'                => $scope,
		'qualification_source_keys' => array( 'qualification:' . $code . '/01' ),
		'fee_source_keys'           => $fees,
		'file'                      => array( 'name' => $fileName, 'original_uploads_path' => '2021/08/' . $fileName, 'sha256' => hash( 'sha256', $body ), 'size' => strlen( $body ), 'page_count' => 1 ),
		'evidence'                  => array( 'old_page_ids' => array( 500 ), 'content_code' => $code, 'confidence' => 'dogrulandi' ),
		'planned_record_status'     => 'draft',
		'currency_approval'         => 'pending',
	);
};
$di_bodies = array( 'A.pdf' => $di_pdf( 'A' ), 'B.pdf' => $di_pdf( 'B' ), 'C.pdf' => $di_pdf( 'C' ) );
foreach ( $di_bodies as $n => $b ) {
	file_put_contents( $di_tmp . '/documents/files/' . $n, $b );
}
$di_records = array(
	$di_rec( '10UY0001-3', 'inceleme_formu', 3, 'Test Mesleği Bir', 'A.pdf', $di_bodies['A.pdf'] ),
	$di_rec( '10UY0002-4', 'inceleme_talimati', 4, 'Test Mesleği İki', 'B.pdf', $di_bodies['B.pdf'], array( 'fee:makine:4:test-iki-kapsam' ), 'Yalnız Kapsam X' ),
	$di_rec( '10UY0003-2', 'inceleme_talimati', 2, 'Test Mesleği Üç', 'C.pdf', $di_bodies['C.pdf'] ),
);
$di_write_manifest = function ( array $records ) use ( $di_tmp ) {
	$doc = array( 'schema_version' => '1.0.0', 'record_type' => 'occupation_documents', 'source' => array( 'archive_file' => 'test.wpress', 'archive_sha256' => str_repeat( 'a', 64 ), 'tool' => 'test' ), 'count' => count( $records ), 'records' => $records );
	file_put_contents( $di_tmp . '/documents/occupation-documents.manifest.json', json_encode( $doc, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES ) );
	return $doc;
};
mb_test( 'Belge fikstürü: sentetik manifest PHP doğrulamasından geçer', array() === $DI::validate_manifest( $di_write_manifest( $di_records ) ) );

$di_files_dir = $di_tmp . '/documents/files';
$di_fv        = function ( array $over ) use ( $di_files_dir, $di_records, $DI ) {
	return $DI::verify_package_file( $di_files_dir, array_merge( $di_records[0]['file'], $over ) );
};
file_put_contents( $di_files_dir . '/NOTPDF.pdf', 'GIF89a' . str_repeat( 'x', 40 ) );
mb_test( 'Paket dosyası: doğru dosya kabul edilir (gerçek yol uploads dışı paket dizininde)', true === $di_fv( array() )['ok'] );
mb_test( 'Paket dosyası: eksik dosya file_missing', 'file_missing' === $di_fv( array( 'name' => 'YOK.pdf' ) )['status'] );
mb_test( 'Paket dosyası: boyut farkı file_invalid', 'file_invalid' === $di_fv( array( 'size' => $di_records[0]['file']['size'] + 1 ) )['status'] );
mb_test( 'Paket dosyası: SHA-256 farkı file_invalid', 'file_invalid' === $di_fv( array( 'sha256' => str_repeat( 'b', 64 ) ) )['status'] );
mb_test( 'Paket dosyası: %PDF- imzası olmayan dosya file_invalid (uzantıya güvenilmez)', 'file_invalid' === $di_fv( array( 'name' => 'NOTPDF.pdf', 'size' => 46, 'sha256' => hash( 'sha256', 'GIF89a' . str_repeat( 'x', 40 ) ) ) )['status'] );
mb_test( 'Paket dosyası: yol geçişi / dizin ayırıcılı ad reddedilir', 'file_invalid' === $di_fv( array( 'name' => '../content/A.pdf' ) )['status'] && 'file_invalid' === $di_fv( array( 'name' => 'sub/A.pdf' ) )['status'] );
if ( function_exists( 'symlink' ) && '\\' !== DIRECTORY_SEPARATOR ) {
	file_put_contents( $di_tmp . '/outside.pdf', $di_bodies['A.pdf'] );
	@symlink( $di_tmp . '/outside.pdf', $di_files_dir . '/LINK.pdf' );
	mb_test( 'Paket dosyası: paket dizini dışına işaret eden symlink reddedilir', is_link( $di_files_dir . '/LINK.pdf' ) && 'file_invalid' === $di_fv( array( 'name' => 'LINK.pdf' ) )['status'] );
	@unlink( $di_files_dir . '/LINK.pdf' );
}
unlink( $di_files_dir . '/NOTPDF.pdf' );

/* ---------------------------------------------------------------- dünya + servis */

$di_env = function () use ( $di_tmp ) {
	$e        = new stdClass();
	$e->world = new MB_Fake_World();
	$e->store = new MB_DI_Fake_Store( $e->world );
	$e->tx    = new MB_Fake_Transaction( $e->world );
	$e->runs  = new MB_Fake_Run_Store( $e->world );
	$e->audit = new MB_DI_Audit( $e->world );
	$e->bumps = 0;
	$content  = $di_tmp . '/content';
	$e->svc   = new MaviBelge_Core_Import_Document_Import(
		$e->store,
		$e->tx,
		$e->runs,
		$e->audit,
		function () use ( $content ) {
			return MaviBelge_Core_Import_Manifest_Loader::load_occupation_documents( $content );
		},
		function () use ( $e ) {
			++$e->bumps;
		}
	);
	// Katalog: üç yeterlilik + B için kapsam tarifesi (yeterliliğe bağlı) + ilgisiz bir tarife.
	$e->q1  = $e->store->add_post( 'mb_yeterlilik', 'publish', 'Test Mesleği Bir', array( '_mb_import_source_key' => 'qualification:10UY0001-3/01' ) );
	$e->q2  = $e->store->add_post( 'mb_yeterlilik', 'publish', 'Test Mesleği İki', array( '_mb_import_source_key' => 'qualification:10UY0002-4/01' ) );
	$e->q3  = $e->store->add_post( 'mb_yeterlilik', 'publish', 'Test Mesleği Üç', array( '_mb_import_source_key' => 'qualification:10UY0003-2/01' ) );
	$e->fee = $e->store->add_post( 'mb_ucret', 'publish', 'Kapsam X', array( '_mb_import_source_key' => 'fee:makine:4:test-iki-kapsam', '_mb_qualification_id' => $e->q2 ) );
	// Yöneticinin önceden yüklediği, C.pdf ile birebir aynı içerikli PDF (yeniden kullanılmalı, asla silinmemeli).
	$e->world->files['eski-yukleme-C.pdf'] = hash( 'sha256', "%PDF-1.4\n% sentetik test belgesi C\n1 0 obj << >> endobj\n%%EOF\n" );
	$e->preAtt                             = $e->store->add_post( 'attachment', 'inherit', 'Eski yükleme', array( 'mime' => 'application/pdf', 'file' => 'eski-yukleme-C.pdf', '_mb_document_sha256' => '' ) );
	return $e;
};
$di_docs = function ( MB_Fake_World $w ) {
	return array_filter( $w->posts, function ( $p ) {
		return 'mb_dokuman' === $p['post_type'];
	} );
};

$E = $di_env();
$di_before = array( $E->world->posts, $E->world->files, $E->world->options, $E->world->audit );
$di_pv     = $E->svc->preview();
mb_test( 'Belge önizleme: 3 belge hazır (A, B yeni ek; C mevcut medya yeniden kullanılır), engel yok',
	true === $di_pv['ok'] && 3 === $di_pv['summary']['ready'] && 0 === $di_pv['summary']['blocked'] && 1 === $di_pv['summary']['reuse_attachments']
	&& 'create' === $di_pv['rows'][0]['attachment']['action'] && 'reuse' === $di_pv['rows'][2]['attachment']['action'] && $E->preAtt === $di_pv['rows'][2]['attachment']['id'] );
mb_test( 'Belge önizleme: ilişkiler gerçek kayıtlara çözülür (yeterlilik kimliği; B için yalnız bağlı kapsam tarifesi)',
	array( $E->q1 ) === $di_pv['rows'][0]['qualification_ids'] && array( $E->q2 ) === $di_pv['rows'][1]['qualification_ids'] && array( $E->fee ) === $di_pv['rows'][1]['fee_ids'] && array() === $di_pv['rows'][0]['fee_ids'] );
mb_test( 'Belge önizleme: HİÇBİR ŞEY yazmaz (yazı, dosya, option, audit aynı)', $di_before === array( $E->world->posts, $E->world->files, $E->world->options, $E->world->audit ) );
mb_test( 'Belge önizleme: plan özeti deterministik (iki önizleme aynı)', $di_pv['plan_digest'] === $E->svc->preview()['plan_digest'] );
mb_test( 'Belge onay ifadesi: BELGE AKTAR <ilk 12> / BELGE AKTARIM GERI AL <ilk 12>; geçersiz özet null',
	'BELGE AKTAR ' . substr( $di_pv['plan_digest'], 0, 12 ) === $DI::confirm_phrase( 'apply', $di_pv['plan_digest'] ) && 0 === strpos( (string) $DI::confirm_phrase( 'rollback', $di_pv['plan_digest'] ), 'BELGE AKTARIM GERI AL ' ) && null === $DI::confirm_phrase( 'apply', 'x' ) && null === $DI::confirm_phrase( 'publish', $di_pv['plan_digest'] ) );

/* ---------------------------------------------------------------- reddedilen uygulamalar */

mb_test( 'Belge uygulama: yanlış özet confirmation_mismatch; hiçbir şey yazılmaz', 'confirmation_mismatch' === $E->svc->apply_import( str_repeat( 'c', 64 ) )['error_code'] && $di_before === array( $E->world->posts, $E->world->files, $E->world->options, $E->world->audit ) );
$E->runs->locked = true;
mb_test( 'Belge uygulama: import kilidi tutuluyorsa locked', 'locked' === $E->svc->apply_import( $di_pv['plan_digest'] )['error_code'] );
$E->runs->locked = false;
$E->tx->preflightOk = false;
mb_test( 'Belge uygulama: transaction ön kontrolü başarısızsa infrastructure_unavailable', 'infrastructure_unavailable' === $E->svc->apply_import( $di_pv['plan_digest'] )['error_code'] );
$E->tx->preflightOk = true;

/* ---------------------------------------------------------------- hata enjeksiyonu: 2. doküman yazımı başarısız */

$E->store->failDocumentAt = 2;
$di_fail = $E->svc->apply_import( $di_pv['plan_digest'] );
mb_test( 'Belge uygulama hatası: 2. doküman yazılamazsa transaction geri alınır — hiçbir doküman/ek kalmaz, durum yok',
	false === $di_fail['ok'] && 'document_insert_failed' === $di_fail['error_code'] && array() === $di_docs( $E->world ) && $di_before[0] === $E->world->posts && null === $E->store->get_state() && in_array( 'rollback', $E->tx->log, true ) );
mb_test( 'Belge uygulama hatası: bu çalıştırmanın kopyaladığı dosya telafi edilir; önceden var olan dosya korunur', $di_before[1] === $E->world->files && isset( $E->world->files['eski-yukleme-C.pdf'] ) );
$E->store->failDocumentAt = null;

$E->audit->fail = true;
$di_afail       = $E->svc->apply_import( $di_pv['plan_digest'] );
mb_test( 'Belge uygulama hatası: audit yazılamazsa da tam geri alma + dosya telafisi', 'audit_failed' === $di_afail['error_code'] && $di_before[0] === $E->world->posts && $di_before[1] === $E->world->files );
$E->audit->fail = false;

/* ---------------------------------------------------------------- başarılı uygulama */

$di_res  = $E->svc->apply_import( $di_pv['plan_digest'] );
$di_docs1 = $di_docs( $E->world );
$di_by_key = array();
foreach ( $di_docs1 as $id => $p ) {
	$di_by_key[ $p['meta']['_mb_import_source_key'] ] = $id;
}
mb_test( 'Belge uygulama: 3 TASLAK doküman, Kayıt Durumu aktif, doğru tür/no/sürüm/ilişki/kaynak anahtarı/SHA',
	true === $di_res['ok'] && 3 === $di_res['processed'] && 3 === count( $di_docs1 )
	&& array_reduce( $di_docs1, function ( $c, $p ) {
		return $c && 'draft' === $p['post_status'] && 'active' === $p['meta']['_mb_record_status'] && in_array( $p['meta']['_mb_document_type'], MaviBelge_Core_Meta_Schema::OCCUPATION_DOCUMENT_TYPES, true );
	}, true )
	&& 'F76' === $E->world->posts[ $di_by_key['document:10UY0001-3:inceleme-formu'] ]['meta']['_mb_document_number']
	&& array( $E->fee ) === $E->world->posts[ $di_by_key['document:10UY0002-4:inceleme-talimati'] ]['meta']['_mb_related_fee_ids']
	&& 'Yalnız Kapsam X' === $E->world->posts[ $di_by_key['document:10UY0002-4:inceleme-talimati'] ]['meta']['_mb_scope_note']
	&& ! isset( $E->world->posts[ $di_by_key['document:10UY0001-3:inceleme-formu'] ]['meta']['_mb_scope_note'] ) );
mb_test( 'Belge uygulama: C mevcut medyayı yeniden kullanır (yeni dosya YOK); A ve B için birer yeni ek ve dosya',
	$E->preAtt === $E->world->posts[ $di_by_key['document:10UY0003-2:inceleme-talimati'] ]['meta']['_mb_attachment_id'] && 3 === count( $E->world->files ) && isset( $E->world->files['A.pdf'], $E->world->files['B.pdf'] ) );
mb_test( 'Belge uygulama: audit import_documents_applied (3 öğe; ek oluşturuldu/yeniden kullanıldı ayrımı; yol/içerik yok), önbellek geçersizleştirildi',
	'import_documents_applied' === end( $E->world->audit )['event'] && 3 === count( end( $E->world->audit )['context']['items'] ) && 'reused' === end( $E->world->audit )['context']['items'][2]['attachment'] && 1 === $E->bumps );

/* ---------------------------------------------------------------- ikinci çalıştırma: no-op */

$di_snap2 = array( $E->world->posts, $E->world->files );
$di_pv2   = $E->svc->preview();
$di_res2  = $E->svc->apply_import( $di_pv2['plan_digest'] );
mb_test( 'Belge ikinci çalıştırma: hepsi "zaten aktarılmış", onay ifadesi yok sayılır; uygulama no-op (yeni doküman/ek/dosya YOK)',
	3 === $di_pv2['summary']['applied'] && 0 === $di_pv2['summary']['ready'] && true === $di_res2['ok'] && 0 === $di_res2['processed'] && $di_snap2 === array( $E->world->posts, $E->world->files ) );

/* ---------------------------------------------------------------- yönetici düzenlemesi korunur */

$di_a = $di_by_key['document:10UY0001-3:inceleme-formu'];
$E->world->posts[ $di_a ]['post_title']                     = 'Yöneticinin düzelttiği başlık';
$E->world->posts[ $di_a ]['meta']['_mb_document_version']   = 'Rev.01 / 01.01.2026';
$di_pv3 = $E->svc->preview();
$E->svc->apply_import( $di_pv3['plan_digest'] );
mb_test( 'Belge yönetici düzenlemesi: aynı kaynak anahtarlı belge "zaten aktarılmış" sayılır, yeniden aktarımda başlık/sürüm EZİLMEZ',
	'applied' === $di_pv3['rows'][0]['status'] && 'Yöneticinin düzelttiği başlık' === $E->world->posts[ $di_a ]['post_title'] && 'Rev.01 / 01.01.2026' === $E->world->posts[ $di_a ]['meta']['_mb_document_version'] );
mb_test( 'Belge geri alma görünümü: düzenlenen belge changed_since_apply → geri alma ifadesi verilmez, istek reddedilir',
	1 === $di_pv3['rollback']['blocked'] && 'changed_since_apply' === $di_pv3['rollback']['rows'][0]['status'] && 'changed_since_apply' === $E->svc->rollback_import( $di_pv3['rollback']['rollback_digest'] )['error_code'] && 3 === count( $di_docs( $E->world ) ) );
$E->world->posts[ $di_a ]['post_title'] = $di_docs1[ $di_a ]['post_title'];
$E->world->posts[ $di_a ]['meta']['_mb_document_version'] = 'Rev.00 / 20.05.2019';

/* ---------------------------------------------------------------- yeni PDF sürümü: üzerine yazılmaz */

$di_newB = $di_pdf( 'B-v2' );
file_put_contents( $di_files_dir . '/B2.pdf', $di_newB );
$di_records_v2 = $di_records;
$di_records_v2[1]['file'] = array( 'name' => 'B2.pdf', 'original_uploads_path' => '2025/09/B2.pdf', 'sha256' => hash( 'sha256', $di_newB ), 'size' => strlen( $di_newB ), 'page_count' => 1 );
$di_write_manifest( $di_records_v2 );
$di_snap4 = array( $E->world->posts, $E->world->files );
$di_pv4   = $E->svc->preview();
mb_test( 'Belge yeni sürüm: aynı kaynak anahtarı + farklı SHA → new_version_pending (engel değil), uygulanacak bir şey yok; mevcut doküman ve eki DEĞİŞMEZ',
	'new_version_pending' === $di_pv4['rows'][1]['status'] && 0 === $di_pv4['summary']['blocked'] && 1 === $di_pv4['summary']['skipped'] && 0 === $E->svc->apply_import( $di_pv4['plan_digest'] )['processed'] && $di_snap4 === array( $E->world->posts, $E->world->files ) );
$di_write_manifest( $di_records );

/* ---------------------------------------------------------------- geri alma: yalnız bu aktarımın oluşturdukları */

$di_pv5 = $E->svc->preview();
$di_rb  = $E->svc->rollback_import( $di_pv5['rollback']['rollback_digest'] );
mb_test( 'Belge geri alma: 3 doküman silinir, bu aktarımın oluşturduğu A/B ekleri + dosyaları silinir; ÖNCEDEN VAR OLAN medya (C) korunur',
	true === $di_rb['ok'] && 3 === $di_rb['processed'] && 0 === $di_rb['attachments_kept'] && array() === $di_docs( $E->world ) && isset( $E->world->posts[ $E->preAtt ] ) && array( 'eski-yukleme-C.pdf' ) === array_keys( $E->world->files ) );
mb_test( 'Belge geri alma: durum temizlenir, audit import_documents_rolled_back, önbellek geçersizleştirildi, sonraki önizleme yeniden 3 hazır',
	null === $E->store->get_state() && 'import_documents_rolled_back' === end( $E->world->audit )['event'] && 2 === $E->bumps && 3 === $E->svc->preview()['summary']['ready'] );
mb_test( 'Belge geri alma: geri alınacak aktarım yoksa nothing_to_rollback', 'nothing_to_rollback' === $E->svc->rollback_import( str_repeat( 'd', 64 ) )['error_code'] );

/* ---------------------------------------------------------------- paylaşılan medya geri almada silinmez */

$E2   = $di_env();
$pvx  = $E2->svc->preview();
$E2->svc->apply_import( $pvx['plan_digest'] );
$di_attA = null;
foreach ( $di_docs( $E2->world ) as $p ) {
	if ( 'document:10UY0001-3:inceleme-formu' === $p['meta']['_mb_import_source_key'] ) {
		$di_attA = $p['meta']['_mb_attachment_id'];
	}
}
$di_manual = $E2->store->add_post( 'mb_dokuman', 'publish', 'Yöneticinin ayrı dokümanı', array( '_mb_attachment_id' => $di_attA ) );
$pvy = $E2->svc->preview();
$rby = $E2->svc->rollback_import( $pvy['rollback']['rollback_digest'] );
mb_test( 'Belge geri alma: aktarılan eki başka bir doküman kullanıyorsa ek ve dosyası SİLİNMEZ (attachments_kept=1); yöneticinin dokümanı kalır',
	true === $rby['ok'] && 1 === $rby['attachments_kept'] && isset( $E2->world->posts[ $di_attA ], $E2->world->posts[ $di_manual ] ) && isset( $E2->world->files['A.pdf'] ) && ! isset( $E2->world->files['B.pdf'] ) );

/* ---------------------------------------------------------------- engeller */

$E3 = $di_env();
$E3->store->add_post( 'mb_dokuman', 'draft', $di_records[0]['title'], array() );
$E3->world->posts[ $E3->fee ]['meta']['_mb_qualification_id'] = $E3->q1;
unset( $E3->world->posts[ $E3->q3 ] );
$pvz = $E3->svc->preview();
mb_test( 'Belge engelleri: aynı başlıklı aktarım dışı doküman title_conflict; başka yeterliliğe bağlı kapsam tarifesi fee_not_related; olmayan yeterlilik qualification_missing',
	'title_conflict' === $pvz['rows'][0]['status'] && 'fee_not_related' === $pvz['rows'][1]['status'] && 'qualification_missing' === $pvz['rows'][2]['status'] && 3 === $pvz['summary']['blocked'] );
mb_test( 'Belge engelleri: engel varsa uygulama blocked_rows; hiçbir şey yazılmaz (hepsi ya da hiçbiri)', 'blocked_rows' === $E3->svc->apply_import( $pvz['plan_digest'] )['error_code'] && 1 === count( $di_docs( $E3->world ) ) );
unlink( $di_files_dir . '/A.pdf' );
$E4 = $di_env();
mb_test( 'Belge engelleri: paket dosyası yoksa file_missing (bağlantısız doküman OLUŞTURULMAZ)', 'file_missing' === $E4->svc->preview()['rows'][0]['status'] );
file_put_contents( $di_files_dir . '/A.pdf', $di_bodies['A.pdf'] . 'x' );
mb_test( 'Belge engelleri: paket dosyası değişmişse file_invalid', 'file_invalid' === $E4->svc->preview()['rows'][0]['status'] );
file_put_contents( $di_tmp . '/documents/occupation-documents.manifest.json', '{"schema_version":"1.0.0"}' );
mb_test( 'Belge manifesti bozuksa önizleme manifest_invalid ve uygulama reddedilir', 'manifest_invalid' === $E4->svc->preview()['error_code'] && false === $E4->svc->apply_import( str_repeat( 'e', 64 ) )['ok'] );

/* ---------------------------------------------------------------- audit bağlamı kapalı */

$di_ok_item = array( 'source_key' => 'document:10UY0001-3:inceleme-formu', 'type' => 'document', 'decision' => 'create', 'target_id' => 5, 'attachment_id' => 6, 'attachment' => 'created', 'sha256' => str_repeat( 'a', 64 ) );
mb_test( 'Belge audit bağlamı: geçerli öğe kabul; fazla anahtar (yol), yanlış tür/karar, boş öğe listesi reddedilir',
	null !== $DI::audit_context( array( 'batch_no' => 0, 'items' => array( $di_ok_item ) ) )
	&& null === $DI::audit_context( array( 'batch_no' => 0, 'items' => array( $di_ok_item + array( 'path' => '/var/www' ) ) ) )
	&& null === $DI::audit_context( array( 'batch_no' => 0, 'items' => array( array_merge( $di_ok_item, array( 'type' => 'fee' ) ) ) ) )
	&& null === $DI::audit_context( array( 'batch_no' => 0, 'items' => array( array_merge( $di_ok_item, array( 'decision' => 'update' ) ) ) ) )
	&& null === $DI::audit_context( array( 'batch_no' => 0, 'items' => array() ) )
	&& null === $DI::audit_context( array( 'batch_no' => 0, 'items' => array( $di_ok_item ), 'title' => 'x' ) ) );

/* temizlik */
foreach ( array_merge( glob( $di_files_dir . '/*' ), array( $di_tmp . '/documents/occupation-documents.manifest.json', $di_tmp . '/outside.pdf' ) ) as $f ) {
	if ( is_file( $f ) || is_link( $f ) ) {
		@unlink( $f );
	}
}
@rmdir( $di_files_dir );
@rmdir( $di_tmp . '/documents' );
@rmdir( $di_tmp . '/content' );
@rmdir( $di_tmp );
