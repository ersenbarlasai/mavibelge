<?php
/**
 * TEST FIXTURE — YALNIZ silinebilir `mbfx_` fixture veritabanı. 2026-12-16: tarifede olup meslek kaydı olmayan mesleklerin taslak
 * olarak eklenmesi (Araçlar > İçe Aktarım Dry-Run > 9) GERÇEK WordPress'te.
 * Fazlar: setup (gerçek katalog + yayın; canlıdaki gibi 19 bağlantısız ücret), sig (yazma kanıtı), snap (bağlantılar + yeni meslekler),
 *   rest (bağlantı alanı ve yeni meslekler DIŞINDAKİ tüm yazı/meta imzası), publish SEKTÖR, code ID [KOD], inject (2. ücret bağlanamaz).
 * Ana `wp_` tablolarına dokunulmaz. Parola/çerez basılmaz.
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
$dir   = MAVIBELGE_IMPORT_MANIFEST_DIR;
$STATE = MaviBelge_Core_Import_WP_Tariff_Occupation_Store::STATE_OPTION;
// Bu aracın oluşturduğu meslekler: içe aktarım kaynak anahtarı taşımayan yeterlilikler.
$created = function () {
	$out = array();
	foreach ( get_posts( array( 'post_type' => 'mb_yeterlilik', 'post_status' => 'any', 'numberposts' => -1, 'orderby' => 'ID', 'order' => 'ASC' ) ) as $p ) {
		if ( '' === (string) get_post_meta( $p->ID, '_mb_import_source_key', true ) ) {
			$out[] = $p;
		}
	}
	return $out;
};

if ( 'setup' === $phase ) {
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
	echo wp_json_encode( array( 'ok' => true, 'quals' => (int) wp_count_posts( 'mb_yeterlilik' )->publish, 'fees' => (int) wp_count_posts( 'mb_ucret' )->publish, 'created' => count( $created() ) ) );
	return;
}

if ( 'sig' === $phase ) {
	$parts = array();
	foreach ( array( $wpdb->posts, $wpdb->postmeta, $wpdb->term_relationships, $wpdb->prefix . 'mb_audit_log', $wpdb->prefix . 'mb_import_runs' ) as $table ) {
		$parts[] = md5( serialize( $wpdb->get_results( "SELECT * FROM {$table}", ARRAY_N ) ) );
	}
	$parts[] = md5( serialize( $wpdb->get_results( "SELECT option_name, option_value FROM {$wpdb->options} WHERE option_name LIKE 'mavibelge_core_%' AND option_name <> 'mavibelge_core_cache_gen' ORDER BY option_name", ARRAY_N ) ) );
	echo md5( implode( ',', $parts ) ), "\n";
	return;
}

if ( 'rest' === $phase ) {
	$ids = array_merge( array( 0 ), wp_list_pluck( $created(), 'ID' ) );
	$in  = implode( ',', array_map( 'intval', $ids ) );
	echo md5(
		serialize( $wpdb->get_results( "SELECT * FROM {$wpdb->posts} WHERE ID NOT IN ({$in}) ORDER BY ID", ARRAY_N ) )
		. serialize( $wpdb->get_results( "SELECT post_id, meta_key, meta_value FROM {$wpdb->postmeta} WHERE post_id NOT IN ({$in}) AND meta_key <> '_mb_qualification_id' ORDER BY post_id, meta_key, meta_id", ARRAY_N ) )
		. serialize( $wpdb->get_results( "SELECT * FROM {$wpdb->term_relationships} WHERE object_id NOT IN ({$in}) ORDER BY object_id, term_taxonomy_id", ARRAY_N ) )
	), "\n";
	return;
}

if ( 'snap' === $phase ) {
	$fees = array();
	foreach ( get_posts( array( 'post_type' => 'mb_ucret', 'post_status' => 'any', 'numberposts' => -1, 'fields' => 'ids' ) ) as $id ) {
		$fees[ (string) get_post_meta( $id, '_mb_import_source_key', true ) ] = (int) get_post_meta( $id, '_mb_qualification_id', true );
	}
	ksort( $fees );
	$new = array();
	foreach ( $created() as $p ) {
		$new[] = array(
			'id'      => $p->ID,
			'title'   => $p->post_title,
			'status'  => $p->post_status,
			'level'   => (string) get_post_meta( $p->ID, '_mb_level', true ),
			'record'  => (string) get_post_meta( $p->ID, '_mb_record_status', true ),
			'myk'     => (string) get_post_meta( $p->ID, '_mb_myk_code', true ),
			'sectors' => wp_get_object_terms( $p->ID, 'mb_sektor', array( 'fields' => 'slugs' ) ),
			'url'     => 'publish' === $p->post_status ? (string) get_permalink( $p ) : home_url( '/?post_type=mb_yeterlilik&p=' . $p->ID ),
		);
	}
	$events = array();
	foreach ( $wpdb->get_results( "SELECT event_type, COUNT(*) c FROM {$wpdb->prefix}mb_audit_log GROUP BY event_type", ARRAY_A ) as $r ) {
		$events[ $r['event_type'] ] = (int) $r['c'];
	}
	$state = get_option( $STATE, null );
	echo wp_json_encode(
		array(
			'version' => MAVIBELGE_CORE_VERSION,
			'fees'    => $fees,
			'new'     => $new,
			'audit'   => $events,
			'applies' => is_array( $state ) ? count( $state['applies'] ) : 0,
			'enerji'  => (string) get_term_link( 'enerji', 'mb_sektor' ),
			'ucret'   => (string) get_permalink( get_page_by_path( 'sinav-ucretleri' ) ),
		)
	);
	return;
}

if ( 'publish' === $phase ) {
	// Kurum teyidi sonrası yönetici adımı (Yeterlilikler ekranında "Yayımla").
	$n = 0;
	foreach ( $created() as $p ) {
		if ( has_term( (string) $args[1], 'mb_sektor', $p->ID ) ) {
			wp_update_post( array( 'ID' => $p->ID, 'post_status' => 'publish' ) );
			$n += 'publish' === get_post_status( $p->ID ) ? 1 : 0;
		}
	}
	echo $n, "\n";
	return;
}

if ( 'code' === $phase ) {
	if ( ! isset( $args[2] ) ) {
		delete_post_meta( (int) $args[1], '_mb_myk_code' );
	} else {
		update_post_meta( (int) $args[1], '_mb_myk_code', (string) $args[2] );
	}
	echo (string) get_post_meta( (int) $args[1], '_mb_myk_code', true ), "\n";
	return;
}

if ( 'inject' === $phase ) {
	// Gerçek WP deposu; yalnız 2. ücret bağlantısı bilerek başarısız -> tek transaction'ın tamamı geri alınmalı.
	$store   = new class() extends MaviBelge_Core_Import_WP_Tariff_Occupation_Store {
		public $calls = 0;
		public function set_fee_link( $feeId, $expected, $qualificationId ) {
			return 2 === ++$this->calls ? false : parent::set_fee_link( $feeId, $expected, $qualificationId );
		}
	};
	$factory = new MaviBelge_Core_Import_Runtime_Factory( array( 'manifest_dir' => $dir, 'tariff_occupation_store' => $store ) );
	$tool    = $factory->tariff_occupations();
	$pv      = $tool->preview();
	$res     = $tool->apply_occupations( $pv['plan_digest'] );
	echo wp_json_encode( array( 'result' => $res, 'calls' => $store->calls, 'created' => count( $created() ), 'state' => get_option( $STATE, null ) ) );
	return;
}
$fail( 'bilinmeyen faz: ' . $phase );
