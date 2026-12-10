<?php
/**
 * TEST FIXTURE — YALNIZ silinebilir `mbfx_` fixture veritabanı. 2026-12-09 meslek grubu (tarife grubu) düzeltmesinin GERÇEK
 * WordPress üzerinde, CANLIDAKİ GİBİ ESKİ VERİ ile sınanması.
 *
 * Fazlar (`wp eval-file group-correction-fixtures.php <faz>`):
 *   old  : ÇALIŞAN EKLENTİ 0.5.6 OLMALIDIR (HEAD'den `mbfx-core-056` olarak kopyalanır) ve MAVIBELGE_IMPORT_MANIFEST_DIR HEAD'in
 *          (düzeltilmemiş) data/content kopyasıdır. Canlı ile aynı akış: eski katalog temizlenir -> sayfalar -> sektör görselleri
 *          eşlenir -> sectors/qualifications/all aktarımı -> sayfalar + yeterlilikler yayına -> 103 ücret Faz 15 yayıncısıyla yayına.
 *          Sonra bir yönetici düzenlemesi taklit edilir: düzeltilecek bir ücretin (Elektrik Tesisatçısı S3) fiyatı panelden değişir.
 *   snap : (0.5.7) terim/yeterlilik/ücret durumunun KARŞILAŞTIRILABİLİR fotoğrafı + audit olay sayıları + düzeltme durumu.
 * Çıktı: JSON. Ana `wp_` tablolarına dokunulmaz. Parola/çerez basılmaz.
 */
global $wpdb;
if ( 'mbfx_' !== $wpdb->prefix ) {
	fwrite( STDERR, "HATA: yalnız mbfx_ fixture önekinde çalışır.\n" );
	exit( 1 );
}
$phase = isset( $args[0] ) ? (string) $args[0] : '';
$fail  = function ( $m ) {
	fwrite( STDERR, $m . "\n" );
	exit( 1 );
};
$feeBySource = function ( $sourceKey ) {
	$ids = get_posts( array( 'post_type' => 'mb_ucret', 'post_status' => 'any', 'meta_key' => '_mb_import_source_key', 'meta_value' => $sourceKey, 'fields' => 'ids', 'numberposts' => 2 ) );
	return 1 === count( $ids ) ? (int) $ids[0] : 0;
};

if ( 'old' === $phase ) {
	if ( ! defined( 'MAVIBELGE_CORE_VERSION' ) || '0.5.6' !== MAVIBELGE_CORE_VERSION ) {
		$fail( 'eski faz 0.5.6 eklentisiyle çalışmalı; çalışan: ' . ( defined( 'MAVIBELGE_CORE_VERSION' ) ? MAVIBELGE_CORE_VERSION : 'yok' ) );
	}
	$dir    = MAVIBELGE_IMPORT_MANIFEST_DIR;
	$imgDir = ABSPATH . 'wp-content/uploads/mbfx-catalog';
	$svc    = function () use ( $dir ) {
		return new MaviBelge_Core_Import_Admin_Run_Service( new MaviBelge_Core_Import_Runtime_Factory( array( 'manifest_dir' => $dir ) ) );
	};
	foreach ( (array) get_terms( array( 'taxonomy' => 'mb_sektor', 'hide_empty' => false, 'fields' => 'ids' ) ) as $termId ) {
		wp_delete_term( (int) $termId, 'mb_sektor' );
	}
	foreach ( array( 'mb_yeterlilik', 'mb_ucret' ) as $type ) {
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
		if ( ! isset( $byFile[ $label ] ) ) {
			$fail( 'eşlenecek görsel yok: ' . $slug );
		}
		$map[ $slug ] = (int) $byFile[ $label ];
	}
	$saved = $svc()->save_image_map( $map );
	if ( true !== $saved['ok'] ) {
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
		$pr = $svc()->publish_pages( $pp['plan_digest'], $pp['phrase'], $rem, get_current_user_id() );
		if ( empty( $pr['ok'] ) ) {
			$fail( 'sayfa yayını başarısız: ' . (string) $pr['error_code'] );
		}
		$rem = (int) $pr['remaining'];
	}
	foreach ( get_posts( array( 'post_type' => 'mb_yeterlilik', 'post_status' => 'draft', 'numberposts' => -1, 'fields' => 'ids' ) ) as $qid ) {
		$res = wp_update_post( array( 'ID' => (int) $qid, 'post_status' => 'publish' ), true );
		if ( is_wp_error( $res ) ) {
			$fail( 'yeterlilik yayınlanamadı: ' . (int) $qid );
		}
	}
	update_option( 'mb_active_tariff_period', '2026' );
	// Faz 15 toplu ücret yayını (0.5.6 yayıncısı; işaret = marker(sk, 0.5.6 içerik özeti)).
	$pv        = $svc()->preview_fee_publish();
	$remaining = (int) $pv['summary']['ready'];
	for ( $i = 0; $i < 20 && $remaining > 0; $i++ ) {
		$r = $svc()->activate_fees( $pv['plan_digest'], $pv['activate_phrase'], $remaining );
		if ( empty( $r['ok'] ) ) {
			$fail( 'ücret yayını başarısız: ' . (string) $r['error_code'] );
		}
		$remaining = (int) $r['remaining'];
	}
	// Yönetici düzenlemesi (panelden fiyat değişikliği): araç bu değeri EZMEMELİ ve yeni taban olarak BENİMSEMEMELİ.
	$edited = $feeBySource( 'fee:enerji:3:elektrik-tesisatcisi' );
	$opts   = get_post_meta( $edited, '_mb_price_options', true );
	$opts[0]['amount_kurus'] = 1250000;
	update_post_meta( $edited, '_mb_price_options', $opts );
	update_post_meta( $edited, '_mb_min_amount_kurus', 1250000 );
	update_post_meta( $edited, '_mb_max_amount_kurus', 1250000 );
	flush_rewrite_rules( false );
	echo wp_json_encode( array( 'ok' => true, 'version' => MAVIBELGE_CORE_VERSION, 'fee_publish_ready' => (int) $pv['summary']['ready'], 'edited_fee_id' => $edited ) ), "\n";
	exit( 0 );
}

if ( 'snap' === $phase ) {
	$terms = array();
	foreach ( (array) get_terms( array( 'taxonomy' => 'mb_sektor', 'hide_empty' => false ) ) as $t ) {
		$terms[ $t->slug ] = array(
			'id'          => (int) $t->term_id,
			'name'        => $t->name,
			'description' => $t->description,
			'icon'        => (string) get_term_meta( $t->term_id, '_mb_icon_key', true ),
			'image'       => (string) get_term_meta( $t->term_id, '_mb_image_attachment_id', true ),
			'hash'        => (string) get_term_meta( $t->term_id, '_mb_last_applied_hash', true ),
			'source_key'  => (string) get_term_meta( $t->term_id, '_mb_import_source_key', true ),
			'url'         => (string) get_term_link( $t ),
			'count'       => (int) $t->count,
		);
	}
	ksort( $terms );
	$quals = array();
	foreach ( get_posts( array( 'post_type' => 'mb_yeterlilik', 'post_status' => 'any', 'numberposts' => -1 ) ) as $p ) {
		$slugs = wp_get_object_terms( $p->ID, 'mb_sektor', array( 'fields' => 'slugs' ) );
		sort( $slugs );
		$meta = get_post_meta( $p->ID );
		unset( $meta['_mb_last_applied_hash'], $meta['_edit_lock'], $meta['_edit_last'] );
		ksort( $meta );
		$quals[ (string) get_post_meta( $p->ID, '_mb_import_source_key', true ) ] = array(
			'id'     => (int) $p->ID,
			'status' => $p->post_status,
			'title'  => $p->post_title,
			'url'    => (string) get_permalink( $p ),
			'groups' => $slugs,
			'hash'   => (string) get_post_meta( $p->ID, '_mb_last_applied_hash', true ),
			'rest'   => md5( serialize( $meta ) . $p->post_content . $p->post_name ),
		);
	}
	ksort( $quals );
	$fees = array();
	foreach ( get_posts( array( 'post_type' => 'mb_ucret', 'post_status' => 'any', 'numberposts' => -1 ) ) as $p ) {
		$meta = get_post_meta( $p->ID );
		unset( $meta['_mb_sector_slug'], $meta['_mb_last_applied_hash'], $meta['_mb_fee_publication_marker'], $meta['_edit_lock'], $meta['_edit_last'] );
		ksort( $meta );
		$fees[ (string) get_post_meta( $p->ID, '_mb_import_source_key', true ) ] = array(
			'id'            => (int) $p->ID,
			'status'        => $p->post_status,
			'record_status' => (string) get_post_meta( $p->ID, '_mb_record_status', true ),
			'name'          => (string) get_post_meta( $p->ID, '_mb_profession_name', true ),
			'sector'        => (string) get_post_meta( $p->ID, '_mb_sector_slug', true ),
			'hash'          => (string) get_post_meta( $p->ID, '_mb_last_applied_hash', true ),
			'marker'        => (string) get_post_meta( $p->ID, '_mb_fee_publication_marker', true ),
			'options'       => get_post_meta( $p->ID, '_mb_price_options', true ),
			'rest'          => md5( serialize( $meta ) . $p->post_title . $p->post_content . $p->post_name ),
		);
	}
	ksort( $fees );
	$audit = array();
	$t     = MaviBelge_Core_Audit_Log::table_name();
	foreach ( (array) $wpdb->get_results( "SELECT event_type, COUNT(*) AS n FROM {$t} WHERE event_type LIKE 'import_group_correction%' GROUP BY event_type", ARRAY_A ) as $row ) {
		$audit[ $row['event_type'] ] = (int) $row['n'];
	}
	echo wp_json_encode(
		array(
			'version'    => MAVIBELGE_CORE_VERSION,
			'terms'      => $terms,
			'quals'      => $quals,
			'fees'       => $fees,
			'audit'      => $audit,
			'state'      => false !== get_option( 'mavibelge_core_group_correction_state', false ),
			'cache_gen'  => get_option( 'mavibelge_core_cache_gen', null ),
			'fee_list'   => (string) get_permalink( get_page_by_path( 'sinav-ucretleri' ) ),
			'apply_form' => (string) get_permalink( get_page_by_path( 'online-basvuru' ) ),
		)
	), "\n";
	exit( 0 );
}

if ( 'sig' === $phase ) {
	// Yazma olmadığının kanıtı: katalog tabloları + eklenti option'ları + audit + run tablolarının imzası.
	$parts = array();
	foreach ( array( $wpdb->posts, $wpdb->postmeta, $wpdb->terms, $wpdb->termmeta, $wpdb->term_taxonomy, $wpdb->term_relationships, MaviBelge_Core_Audit_Log::table_name(), MaviBelge_Core_Import_Wpdb_Run_Store::runs_table() ) as $table ) {
		$parts[] = md5( serialize( $wpdb->get_results( "SELECT * FROM {$table}", ARRAY_N ) ) );
	}
	$parts[] = md5( serialize( $wpdb->get_results( "SELECT option_name, option_value FROM {$wpdb->options} WHERE option_name LIKE 'mavibelge_core_%' AND option_name <> 'mavibelge_core_cache_gen' ORDER BY option_name", ARRAY_N ) ) );
	echo md5( implode( ',', $parts ) ), "\n";
	exit( 0 );
}

$fail( 'bilinmeyen faz: ' . $phase );
