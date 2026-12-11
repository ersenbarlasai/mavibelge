<?php
/**
 * TEST FIXTURE — YALNIZ silinebilir `mbfx_` fixture veritabanı. 2026-12-10 meslek PDF belgeleri aktarımı ve ziyaretçi
 * görünürlüğünün GERÇEK WordPress'te sınanması. Veri dizini: MAVIBELGE_IMPORT_MANIFEST_DIR = /tmp/mbfx-docdata/content
 * (gerçek data/content kopyası); belgeler /tmp/mbfx-docdata/documents (gerçek manifest + kurtarılmış 68 PDF).
 * Yeni yüklemeler uploads/mbfx-catalog/docs altına yazılır (test sonunda tamamen silinir).
 *
 * Fazlar (`wp eval-file occupation-documents-fixtures.php <faz> [arg]`):
 *   setup        : katalog aktarımı (sayfalar/sektörler/yeterlilikler/ücretler) + yayın; ÖNCEDEN YÜKLENMİŞ bir PDF eki (manifestteki
 *                  bir belgeyle birebir aynı içerik) ve bir genel (meslek belgesi olmayan) yayında doküman.
 *   sig          : yazma olmadığının kanıtı (yazı/meta/option/audit/run tabloları + docs dizini dosya listesi).
 *   snap         : aktarılan belgelerin ve eklerinin karşılaştırılabilir fotoğrafı.
 *   edit|unedit  : bir aktarılan belgede yönetici düzenlemesi (sürüm alanı) / geri al.
 *   publish K... : kaynak anahtarıyla belgeleri yayınla (güncellik onayı sonrası yönetici adımı).
 *   set K F V    : belge meta alanı (passive / geçerlilik tarihi) — önbellek kancası üzerinden.
 *   hidefile K|showfile K : ek dosyasını geçici olarak yeniden adlandır / geri getir (eksik dosya).
 *   metasave     : meta kutusu kaydetme korumaları (gerçek nonce + yetki, save_post): PDF olmayan ek, geçersiz ilişki, bağsız tarife.
 *   inject       : belge aktarımında 3. doküman yazımı başarısız -> transaction + dosya telafisi (gerçek uploads).
 *   urls         : ziyaretçi/yönetim URL'leri.
 * Ana `wp_` tablolarına dokunulmaz. Parola/çerez basılmaz.
 */
global $wpdb;
if ( 'mbfx_' !== $wpdb->prefix ) {
	fwrite( STDERR, "HATA: yalnız mbfx_ fixture önekinde çalışır.\n" );
	exit( 1 );
}
// fixture-env'in /tmp yükleme yönlendirmesi yerine HTTP ile AYNI dizin (ekler ziyaretçi tarafından indirilebilmeli).
remove_all_filters( 'upload_dir' );
add_filter(
	'upload_dir',
	function ( $d ) {
		$sub = '/mbfx-catalog/docs';
		wp_mkdir_p( $d['basedir'] . $sub );
		return array_merge( $d, array( 'path' => $d['basedir'] . $sub, 'url' => $d['baseurl'] . $sub, 'subdir' => $sub ) );
	}
);
$phase = isset( $args[0] ) ? (string) $args[0] : '';
$fail  = function ( $m ) {
	fwrite( STDERR, $m . "\n" );
	exit( 1 );
};
$byKey = function ( $type, $key ) {
	$ids = get_posts( array( 'post_type' => $type, 'post_status' => 'any', 'meta_key' => '_mb_import_source_key', 'meta_value' => $key, 'fields' => 'ids', 'numberposts' => 3 ) );
	return 1 === count( $ids ) ? (int) $ids[0] : 0;
};
$dir      = MAVIBELGE_IMPORT_MANIFEST_DIR;
$manifest = json_decode( (string) file_get_contents( dirname( $dir ) . '/documents/occupation-documents.manifest.json' ), true );

if ( 'setup' === $phase ) {
	$imgDir = ABSPATH . 'wp-content/uploads/mbfx-catalog';
	$svc    = function () use ( $dir ) {
		return new MaviBelge_Core_Import_Admin_Run_Service( new MaviBelge_Core_Import_Runtime_Factory( array( 'manifest_dir' => $dir ) ) );
	};
	foreach ( (array) get_terms( array( 'taxonomy' => 'mb_sektor', 'hide_empty' => false, 'fields' => 'ids' ) ) as $termId ) {
		wp_delete_term( (int) $termId, 'mb_sektor' );
	}
	foreach ( array( 'mb_yeterlilik', 'mb_ucret', 'mb_dokuman' ) as $type ) {
		foreach ( get_posts( array( 'post_type' => $type, 'post_status' => array_keys( get_post_stati() ), 'numberposts' => -1, 'fields' => 'ids' ) ) as $postId ) {
			wp_delete_post( (int) $postId, true );
		}
	}
	$sectors = json_decode( file_get_contents( $dir . '/sectors.manifest.json' ), true );
	$byFile  = array();
	foreach ( $sectors['records'] as $rec ) {
		if ( '' === (string) $rec['image'] ) {
			continue;
		}
		$base = basename( $rec['image'] );
		if ( ! isset( $byFile[ $base ] ) ) {
			if ( ! is_readable( $imgDir . '/' . $base ) ) {
				$fail( 'görsel yok: ' . $base );
			}
			$byFile[ $base ] = wp_insert_attachment( array( 'post_title' => 'TEST Sektör Görseli ' . $base, 'post_mime_type' => 'image/png', 'post_status' => 'inherit' ), $imgDir . '/' . $base );
		}
	}
	$map = array();
	foreach ( $svc()->image_map_view()['required'] as $slug => $label ) {
		$map[ $slug ] = (int) $byFile[ $label ];
	}
	if ( true !== $svc()->save_image_map( $map )['ok'] ) {
		$fail( 'görsel eşleme kaydedilemedi' );
	}
	$G = 'MaviBelge_Core_Import_Admin_Gates';
	foreach ( array( 'pages', 'sectors', 'qualifications', 'all' ) as $stage ) {
		$p = $svc()->preview_stage( $stage );
		if ( empty( $p['eligible'] ) ) {
			$fail( $stage . ' önizlemesi uygulanabilir değil' );
		}
		$st = $svc()->start_apply( $stage, (string) $p['plan_digest'], (string) $G::apply_phrase( $stage, (string) $p['plan_digest'] ), get_current_user_id() );
		for ( $i = 0; $i < 40 && ! empty( $st['ok'] ) && in_array( $st['status'], array( 'ready', 'paused' ), true ); $i++ ) {
			$st = $svc()->advance_apply( $st['run_uid'], $st['checkpoint'], get_current_user_id() );
		}
		if ( empty( $st['ok'] ) || 'completed' !== $st['status'] ) {
			$fail( $stage . ' apply tamamlanmadı: ' . wp_json_encode( $st ) );
		}
	}
	$pp  = $svc()->preview_publish();
	$rem = isset( $pp['summary']['ready'] ) ? (int) $pp['summary']['ready'] : 0;
	for ( $i = 0; $i < 10 && $rem > 0; $i++ ) {
		$pr  = $svc()->publish_pages( $pp['plan_digest'], $pp['phrase'], $rem, get_current_user_id() );
		$rem = empty( $pr['ok'] ) ? 0 : (int) $pr['remaining'];
	}
	foreach ( get_posts( array( 'post_type' => 'mb_yeterlilik', 'post_status' => 'draft', 'numberposts' => -1, 'fields' => 'ids' ) ) as $qid ) {
		wp_update_post( array( 'ID' => (int) $qid, 'post_status' => 'publish' ) );
	}
	update_option( 'mb_active_tariff_period', '2026' );
	$pv        = $svc()->preview_fee_publish();
	$remaining = (int) $pv['summary']['ready'];
	for ( $i = 0; $i < 20 && $remaining > 0; $i++ ) {
		$r         = $svc()->activate_fees( $pv['plan_digest'], $pv['activate_phrase'], $remaining );
		$remaining = empty( $r['ok'] ) ? 0 : (int) $r['remaining'];
	}
	// Yöneticinin önceden yüklediği PDF: manifestteki ilk kaydın birebir kopyası, FARKLI dosya adıyla (yeniden kullanılmalı, asla silinmemeli).
	$first = $manifest['records'][0];
	$src   = dirname( $dir ) . '/documents/files/' . $first['file']['name'];
	$up    = wp_upload_dir();
	$dest  = $up['path'] . '/onceden-yuklenmis-belge.pdf';
	copy( $src, $dest );
	$pre = wp_insert_attachment( array( 'post_title' => 'Önceden yüklenmiş belge', 'post_mime_type' => 'application/pdf', 'post_status' => 'inherit' ), $dest );
	// Genel (meslek belgesi olmayan) yayında doküman: yeterlilik sayfasının meslek belgeleri bölümünde GÖRÜNMEMELİ.
	$q0       = $byKey( 'mb_yeterlilik', $first['qualification_source_keys'][0] );
	$genDest  = $up['path'] . '/genel-dokuman.pdf';
	file_put_contents( $genDest, "%PDF-1.4\n% TEST genel doküman\n%%EOF\n" );
	$genAtt   = wp_insert_attachment( array( 'post_title' => 'TEST genel', 'post_mime_type' => 'application/pdf', 'post_status' => 'inherit' ), $genDest );
	// meta_input: yayın hazırlık koruması (wp_insert_post_data) eki olmayan dokümanı taslağa düşürür; ek ekleme anında olmalı.
	$gen = wp_insert_post( array( 'post_type' => 'mb_dokuman', 'post_status' => 'publish', 'post_title' => 'TEST Genel Kurumsal Doküman', 'meta_input' => array( '_mb_attachment_id' => (int) $genAtt, '_mb_record_status' => 'active', '_mb_related_qualification_ids' => array( $q0 ) ) ) );
	if ( 'publish' !== get_post_status( $gen ) ) {
		$fail( 'genel doküman yayınlanamadı' );
	}
	echo wp_json_encode(
		array(
			'ok'           => true,
			'quals'        => (int) wp_count_posts( 'mb_yeterlilik' )->publish,
			'fees'         => (int) wp_count_posts( 'mb_ucret' )->publish,
			'pre_att'      => (int) $pre,
			'pre_sha'      => hash_file( 'sha256', $dest ),
			'first_sha'    => $first['file']['sha256'],
			'general_doc'  => (int) $gen,
			'general_att'  => (int) $genAtt,
			'manifest_cnt' => count( $manifest['records'] ),
		)
	);
	return;
}

if ( 'sig' === $phase ) {
	$parts = array();
	foreach ( array( $wpdb->posts, $wpdb->postmeta, $wpdb->term_relationships, $wpdb->prefix . 'mb_audit_log', $wpdb->prefix . 'mb_import_runs' ) as $table ) {
		$parts[] = md5( serialize( $wpdb->get_results( "SELECT * FROM {$table}", ARRAY_N ) ) );
	}
	$parts[] = md5( serialize( $wpdb->get_results( "SELECT option_name, option_value FROM {$wpdb->options} WHERE option_name LIKE 'mavibelge_core_%' AND option_name <> 'mavibelge_core_cache_gen' ORDER BY option_name", ARRAY_N ) ) );
	$files   = glob( ABSPATH . 'wp-content/uploads/mbfx-catalog/docs/*' );
	sort( $files );
	$parts[] = md5( implode( '|', $files ) );
	echo md5( implode( ',', $parts ) ), "\n";
	return;
}

if ( 'snap' === $phase ) {
	$docs = array();
	foreach ( get_posts( array( 'post_type' => 'mb_dokuman', 'post_status' => 'any', 'numberposts' => -1, 'orderby' => 'ID', 'order' => 'ASC' ) ) as $p ) {
		$key = (string) get_post_meta( $p->ID, '_mb_import_source_key', true );
		$att = (int) get_post_meta( $p->ID, '_mb_attachment_id', true );
		$f   = $att ? get_attached_file( $att ) : '';
		$quals = array();
		foreach ( (array) get_post_meta( $p->ID, '_mb_related_qualification_ids', true ) as $qid ) {
			$quals[] = (string) get_post_meta( (int) $qid, '_mb_import_source_key', true );
		}
		$fees = array();
		foreach ( (array) get_post_meta( $p->ID, '_mb_related_fee_ids', true ) as $fid ) {
			if ( $fid ) {
				$fees[] = (string) get_post_meta( (int) $fid, '_mb_import_source_key', true );
			}
		}
		$docs[ '' !== $key ? $key : 'id:' . $p->ID ] = array(
			'id'       => $p->ID,
			'status'   => $p->post_status,
			'title'    => $p->post_title,
			'type'     => (string) get_post_meta( $p->ID, '_mb_document_type', true ),
			'number'   => (string) get_post_meta( $p->ID, '_mb_document_number', true ),
			'version'  => (string) get_post_meta( $p->ID, '_mb_document_version', true ),
			'scope'    => (string) get_post_meta( $p->ID, '_mb_scope_note', true ),
			'record'   => (string) get_post_meta( $p->ID, '_mb_record_status', true ),
			'sha'      => (string) get_post_meta( $p->ID, '_mb_import_document_sha256', true ),
			'att'      => $att,
			'att_mime' => $att ? (string) get_post_mime_type( $att ) : '',
			'att_sha'  => is_string( $f ) && is_file( $f ) ? hash_file( 'sha256', $f ) : '',
			'att_rel'  => $att ? (string) get_post_meta( $att, '_wp_attached_file', true ) : '',
			'quals'    => $quals,
			'fees'     => $fees,
		);
	}
	$atts = get_posts( array( 'post_type' => 'attachment', 'post_status' => 'any', 'post_mime_type' => 'application/pdf', 'numberposts' => -1, 'fields' => 'ids' ) );
	$files = glob( ABSPATH . 'wp-content/uploads/mbfx-catalog/docs/*' );
	$st    = get_option( 'mavibelge_core_document_import_state', null );
	$aud   = array();
	foreach ( (array) $wpdb->get_results( "SELECT event_type, COUNT(*) c FROM {$wpdb->prefix}mb_audit_log WHERE event_type LIKE 'import_documents_%' GROUP BY event_type", ARRAY_A ) as $row ) {
		$aud[ $row['event_type'] ] = (int) $row['c'];
	}
	echo wp_json_encode( array( 'docs' => $docs, 'pdf_attachments' => count( $atts ), 'docs_dir_files' => count( $files ), 'state_applies' => is_array( $st ) ? count( $st['applies'] ) : 0, 'audit' => $aud, 'version' => MAVIBELGE_CORE_VERSION ) );
	return;
}

if ( 'edit' === $phase || 'unedit' === $phase ) {
	// Özgün durum (meta var mıydı + değer) geçici option'da saklanır; geri alma birebir aynı duruma döner (yoksa meta silinir).
	$id = $byKey( 'mb_dokuman', (string) $args[1] );
	if ( 'edit' === $phase ) {
		update_option( 'mbfx_doc_edit_backup', array( metadata_exists( 'post', $id, '_mb_document_version' ), (string) get_post_meta( $id, '_mb_document_version', true ) ), false );
		update_post_meta( $id, '_mb_document_version', 'Rev.01 / 01.12.2026 (yönetici düzeltmesi)' );
	} else {
		$bak = get_option( 'mbfx_doc_edit_backup' );
		if ( $bak[0] ) {
			update_post_meta( $id, '_mb_document_version', $bak[1] );
		} else {
			delete_post_meta( $id, '_mb_document_version' );
		}
		delete_option( 'mbfx_doc_edit_backup' );
	}
	echo wp_json_encode( array( 'id' => $id ) );
	return;
}

if ( 'publish' === $phase ) {
	$out = array();
	foreach ( array_slice( $args, 1 ) as $key ) {
		$id = $byKey( 'mb_dokuman', $key );
		$r  = wp_update_post( array( 'ID' => $id, 'post_status' => 'publish' ), true );
		$out[ $key ] = is_wp_error( $r ) ? 0 : $id;
	}
	echo wp_json_encode( $out );
	return;
}

if ( 'set' === $phase ) {
	$id = $byKey( 'mb_dokuman', (string) $args[1] );
	update_post_meta( $id, (string) $args[2], (string) $args[3] );
	echo wp_json_encode( array( 'id' => $id ) );
	return;
}

if ( 'hidefile' === $phase || 'showfile' === $phase ) {
	$id  = $byKey( 'mb_dokuman', (string) $args[1] );
	$att = (int) get_post_meta( $id, '_mb_attachment_id', true );
	$f   = get_attached_file( $att );
	$ok  = 'hidefile' === $phase ? rename( $f, $f . '.gizli' ) : rename( $f . '.gizli', $f );
	MaviBelge_Core_Cache::bump(); // Dosya sistemi değişikliği WordPress kancası üretmez; ziyaretçi DTO'su yine is_readable ile doğrulanır.
	echo wp_json_encode( array( 'ok' => $ok ) );
	return;
}

if ( 'metasave' === $phase ) {
	// Gerçek meta kutusu kaydetme yolu: save_post -> MaviBelge_Core_Meta_Boxes::save (gerçek nonce + yetki + alan doğrulaması).
	// Meta kutusu sınıfı yalnız yönetim isteğinde yüklenir; CLI'da aynı dosyalar açıkça yüklenip kanca bağlanır.
	if ( ! class_exists( 'MaviBelge_Core_Meta_Boxes' ) ) {
		require_once MAVIBELGE_CORE_PATH . 'admin/class-admin-notices.php';
		require_once MAVIBELGE_CORE_PATH . 'admin/class-meta-boxes.php';
		MaviBelge_Core_Meta_Boxes::init();
	}
	// Aktarılan belgelerin parmak izine dokunmamak için AYRI geçici meslek belgesi (aktarılan belgenin eki + yeterliliğiyle).
	$key    = (string) $args[1];
	$src    = $byKey( 'mb_dokuman', $key );
	$id     = wp_insert_post( array( 'post_type' => 'mb_dokuman', 'post_status' => 'draft', 'post_title' => 'TEST meta kutusu belgesi', 'meta_input' => array( '_mb_attachment_id' => (int) get_post_meta( $src, '_mb_attachment_id', true ), '_mb_document_type' => 'inceleme_formu', '_mb_record_status' => 'active', '_mb_related_qualification_ids' => array_map( 'intval', (array) get_post_meta( $src, '_mb_related_qualification_ids', true ) ) ) ) );
	$read = function () use ( $id ) {
		return array( (int) get_post_meta( $id, '_mb_attachment_id', true ), (string) get_post_meta( $id, '_mb_document_type', true ), array_map( 'intval', (array) get_post_meta( $id, '_mb_related_qualification_ids', true ) ), array_map( 'intval', (array) get_post_meta( $id, '_mb_related_fee_ids', true ) ) );
	};
	$submit = function ( array $fields ) use ( $id ) {
		$_POST = array_merge( array( MaviBelge_Core_Meta_Boxes::NONCE_NAME => wp_create_nonce( MaviBelge_Core_Meta_Boxes::NONCE_ACTION ) ), $fields );
		wp_update_post( array( 'ID' => $id ) );
		$_POST = array();
		clean_post_cache( $id );
	};
	$before = $read();
	$up     = wp_upload_dir();
	file_put_contents( $up['path'] . '/resim-degil-pdf.png', base64_decode( 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' ) );
	$png = wp_insert_attachment( array( 'post_title' => 'TEST png', 'post_mime_type' => 'image/png', 'post_status' => 'inherit' ), $up['path'] . '/resim-degil-pdf.png' );
	$submit( array( '_mb_attachment_id' => (string) $png ) );
	$afterPng = $read();
	$submit( array( '_mb_related_qualification_ids' => array( '', (string) $before[2][0], '999999' ) ) );
	$afterBadQual = $read();
	// Başka bir yeterliliğin tarifesi (bağsız tarife).
	$otherFee = get_posts( array( 'post_type' => 'mb_ucret', 'post_status' => 'publish', 'numberposts' => 1, 'fields' => 'ids', 'meta_query' => array( array( 'key' => '_mb_qualification_id', 'value' => (string) $before[2][0], 'compare' => '!=' ) ) ) );
	$submit( array( '_mb_related_fee_ids' => array( '', (string) $otherFee[0] ) ) );
	$afterFee = $read();
	// Editör yetkisiz değil: abone kullanıcı (yetkisiz) kaydı hiçbir şey değiştirmez.
	$sub = get_user_by( 'login', 'mbsubscriber' );
	$adm = get_current_user_id();
	wp_set_current_user( $sub ? $sub->ID : 0 );
	$_POST = array( MaviBelge_Core_Meta_Boxes::NONCE_NAME => wp_create_nonce( MaviBelge_Core_Meta_Boxes::NONCE_ACTION ), '_mb_document_type' => 'genel' );
	MaviBelge_Core_Meta_Boxes::save( $id, get_post( $id ) );
	$_POST = array();
	wp_set_current_user( $adm );
	$afterSub = $read();
	// Geçersiz nonce: değişiklik yok.
	$_POST = array( MaviBelge_Core_Meta_Boxes::NONCE_NAME => 'gecersiz', '_mb_document_type' => 'genel' );
	MaviBelge_Core_Meta_Boxes::save( $id, get_post( $id ) );
	$_POST = array();
	$afterNonce = $read();
	// Yeni PDF sürümü seçimi: YENİ ek; önceki ek silinmez.
	$newPdf = $up['path'] . '/yeni-surum-belge.pdf';
	file_put_contents( $newPdf, "%PDF-1.4\n% TEST yeni sürüm\n%%EOF\n" );
	$newAtt = wp_insert_attachment( array( 'post_title' => 'TEST yeni sürüm', 'post_mime_type' => 'application/pdf', 'post_status' => 'inherit' ), $newPdf );
	$submit( array( '_mb_attachment_id' => (string) $newAtt ) );
	$afterNew = $read();
	$oldStill = get_post( $before[0] ) instanceof WP_Post && is_file( (string) get_attached_file( $before[0] ) );
	// Geri: eski eke dön (aktarım durumu değişmedi sayılsın diye değil — bu belge testte yalnız bu fazda kullanılır).
	$submit( array( '_mb_attachment_id' => (string) $before[0] ) );
	$final = $read();
	wp_delete_post( (int) $id, true );
	wp_delete_attachment( (int) $png, true );
	wp_delete_attachment( (int) $newAtt, true );
	echo wp_json_encode(
		array(
			'before'      => $before,
			'png'         => $afterPng,
			'bad_qual'    => $afterBadQual,
			'fee'         => $afterFee,
			'other_fee'   => (int) $otherFee[0],
			'subscriber'  => $afterSub,
			'nonce'       => $afterNonce,
			'new_version' => $afterNew,
			'new_att'     => (int) $newAtt,
			'old_still'   => $oldStill,
			'final'       => $final,
		)
	);
	return;
}

if ( 'inject' === $phase ) {
	// 3. doküman yazımında hata: gerçek uploads'a kopyalanan ilk iki PDF telafi edilmeli, transaction geri alınmalı.
	if ( ! class_exists( 'MB_FX_Failing_Document_Store' ) ) {
		class MB_FX_Failing_Document_Store extends MaviBelge_Core_Import_WP_Document_Store {
			public $calls = 0;
			public function create_document( array $fields ) {
				if ( ++$this->calls === 3 ) {
					return 'document_insert_failed';
				}
				return parent::create_document( $fields );
			}
		}
	}
	$before = array(
		'docs'  => (int) $wpdb->get_var( "SELECT COUNT(*) FROM {$wpdb->posts} WHERE post_type = 'mb_dokuman'" ),
		'atts'  => (int) $wpdb->get_var( "SELECT COUNT(*) FROM {$wpdb->posts} WHERE post_type = 'attachment'" ),
		'files' => count( glob( ABSPATH . 'wp-content/uploads/mbfx-catalog/docs/*' ) ),
	);
	$store   = new MB_FX_Failing_Document_Store();
	$factory = new MaviBelge_Core_Import_Runtime_Factory( array( 'manifest_dir' => $dir, 'document_store' => $store ) );
	$di      = $factory->document_import();
	$pv      = $di->preview();
	$res     = $di->apply_import( (string) $pv['plan_digest'] );
	$after   = array(
		'docs'  => (int) $wpdb->get_var( "SELECT COUNT(*) FROM {$wpdb->posts} WHERE post_type = 'mb_dokuman'" ),
		'atts'  => (int) $wpdb->get_var( "SELECT COUNT(*) FROM {$wpdb->posts} WHERE post_type = 'attachment'" ),
		'files' => count( glob( ABSPATH . 'wp-content/uploads/mbfx-catalog/docs/*' ) ),
	);
	echo wp_json_encode( array( 'ready' => $pv['summary']['ready'], 'result' => $res, 'before' => $before, 'after' => $after, 'calls' => $store->calls, 'state' => get_option( 'mavibelge_core_document_import_state', null ) ) );
	return;
}

if ( 'urls' === $phase ) {
	$q = function ( $key ) use ( $byKey ) {
		return (string) get_permalink( $byKey( 'mb_yeterlilik', $key ) );
	};
	$doc = function ( $key ) use ( $byKey ) {
		$id = $byKey( 'mb_dokuman', $key );
		return $id ? (string) admin_url( 'post.php?post=' . $id . '&action=edit' ) : '';
	};
	echo wp_json_encode(
		array(
			'first_qual'    => $q( $manifest['records'][0]['qualification_source_keys'][0] ),
			'first_qual_id' => $byKey( 'mb_yeterlilik', $manifest['records'][0]['qualification_source_keys'][0] ),
			'mobil_vinc'    => $q( 'qualification:12UY0061-3/04' ),
			'other_qual'    => $q( isset( $args[1] ) ? (string) $args[1] : '' ),
			'first_doc_edit' => $doc( $manifest['records'][0]['source_key'] ),
			'qual_edit'     => (string) admin_url( 'post.php?post=' . $byKey( 'mb_yeterlilik', $manifest['records'][0]['qualification_source_keys'][0] ) . '&action=edit' ),
			'doc_archive'   => (string) get_post_type_archive_link( 'mb_dokuman' ),
		)
	);
	return;
}
$fail( 'bilinmeyen faz: ' . $phase );
