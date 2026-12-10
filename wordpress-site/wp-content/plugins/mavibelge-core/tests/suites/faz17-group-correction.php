<?php
/**
 * 2026-12-09 — meslek grubu (fiyat tarifesi grubu) düzeltmesi: dar bakım aracı (önizleme / uygula / geri al).
 *
 * Gerçekçi başlangıç: GERÇEK manifestlerden düzeltme katmanı GERİ çevrilerek "eski canlı veri" kurulur (14 sektör, liman
 * meslekleri İş Makineleri'nde, elektrik meslekleri Enerji'de), sahte WordPress dünyasına içe aktarılır, yeterlilik hash'leri
 * 0.5.6 biçimine (tek sector_term_id) çevrilir ve 103 ücret Faz 15 yayıncısıyla yayına alınır. Sonra veri paketi GERÇEK
 * düzeltilmiş manifestlerle değiştirilir ve araç çalıştırılır.
 */

$GC        = 'MaviBelge_Core_Import_Group_Correction';
$gc_real   = dirname( __DIR__, 5 ) . '/data/content';
$gc_corr   = json_decode( (string) file_get_contents( $gc_real . '/tariff-group-corrections.json' ), true );
$gc_attach = array( 1001, 1002, 1003, 1004, 1005, 1006, 1007, 1008, 1009 );
$gc_old_map = array( 'makine' => 1001, 'metalurji' => 1002, 'metal' => 1003, 'lojistik' => 1004, 'enerji' => 1005, 'cam' => 1006, 'tekstil' => 1007, 'insaat' => 1008, 'maden' => 1009, 'mermer' => 1009 );
$gc_new_map = array( 'makine' => 1001, 'metalurji' => 1002, 'metal' => 1003, 'lojistik' => 1004, 'elektrik' => 1005, 'cam' => 1006, 'tekstil' => 1007, 'insaat' => 1008, 'maden' => 1009, 'mermer' => 1009 );

/** Bellek içi grup düzeltme deposu (gerçek WP deposuyla aynı sözleşme; option dünyanın transaction'lı option tablosunda). */
class MB_GC_Fake_Store implements MaviBelge_Core_Import_Group_Correction_Store {
	private $w;
	public $failWrites = false;

	public function __construct( MB_Fake_World $world ) {
		$this->w = $world;
	}

	public function read_raw_hash( $type, $id ) {
		if ( 'sector' === $type ) {
			return isset( $this->w->terms[ $id ] ) ? ( isset( $this->w->terms[ $id ]['meta']['_mb_last_applied_hash'] ) ? (string) $this->w->terms[ $id ]['meta']['_mb_last_applied_hash'] : '' ) : null;
		}
		if ( ! isset( $this->w->posts[ $id ] ) ) {
			return null;
		}
		return isset( $this->w->posts[ $id ]['meta']['_mb_last_applied_hash'] ) ? (string) $this->w->posts[ $id ]['meta']['_mb_last_applied_hash'] : '';
	}

	public function read_fee_marker( $postId ) {
		if ( ! isset( $this->w->posts[ $postId ] ) || 'mb_ucret' !== $this->w->posts[ $postId ]['post_type'] ) {
			return null;
		}
		return isset( $this->w->posts[ $postId ]['meta']['_mb_fee_publication_marker'] ) ? (string) $this->w->posts[ $postId ]['meta']['_mb_fee_publication_marker'] : '';
	}

	public function update_fee_group( $postId, $sectorSlug, $hash, $marker ) {
		if ( $this->failWrites || null === $this->read_fee_marker( $postId ) ) {
			return false;
		}
		$this->w->writeLog[]                                      = 'gc_fee:' . $postId;
		$this->w->posts[ $postId ]['meta']['_mb_sector_slug']       = $sectorSlug;
		$this->w->posts[ $postId ]['meta']['_mb_last_applied_hash'] = $hash;
		if ( null !== $marker ) {
			if ( '' === $marker ) {
				unset( $this->w->posts[ $postId ]['meta']['_mb_fee_publication_marker'] );
			} else {
				$this->w->posts[ $postId ]['meta']['_mb_fee_publication_marker'] = $marker;
			}
		}
		return true;
	}

	public function update_qualification_groups( $postId, array $termIds, $hash ) {
		if ( $this->failWrites || ! isset( $this->w->posts[ $postId ] ) ) {
			return false;
		}
		$this->w->writeLog[]                                      = 'gc_qualification:' . $postId;
		$this->w->posts[ $postId ]['terms']['mb_sektor']            = array_values( $termIds );
		$this->w->posts[ $postId ]['meta']['_mb_last_applied_hash'] = $hash;
		return true;
	}

	public function update_sector_fields( $termId, array $fields, $hash ) {
		if ( $this->failWrites || ! isset( $this->w->terms[ $termId ] ) ) {
			return false;
		}
		$this->w->writeLog[] = 'gc_sector:' . $termId;
		$t                   = &$this->w->terms[ $termId ];
		if ( array_key_exists( 'description', $fields ) ) {
			$t['description'] = $fields['description'];
		}
		if ( array_key_exists( 'icon_key', $fields ) ) {
			$t['meta']['_mb_icon_key'] = MB_Fake_World::stored( $fields['icon_key'] );
		}
		if ( array_key_exists( 'image_attachment_id', $fields ) ) {
			$t['meta']['_mb_image_attachment_id'] = MB_Fake_World::stored( $fields['image_attachment_id'] );
		}
		$t['meta']['_mb_last_applied_hash'] = $hash;
		return true;
	}

	public function delete_created_sector_term( $termId, $sourceKey ) {
		if ( ! isset( $this->w->terms[ $termId ] ) || ! isset( $this->w->terms[ $termId ]['meta']['_mb_import_source_key'] ) || $this->w->terms[ $termId ]['meta']['_mb_import_source_key'] !== $sourceKey ) {
			return false;
		}
		$slug = $this->w->terms[ $termId ]['slug'];
		foreach ( $this->w->posts as $p ) {
			if ( ( isset( $p['terms']['mb_sektor'] ) && in_array( $termId, $p['terms']['mb_sektor'], true ) ) || ( isset( $p['meta']['_mb_sector_slug'] ) && $p['meta']['_mb_sector_slug'] === $slug ) ) {
				return false;
			}
		}
		$this->w->writeLog[] = 'gc_delete_term:' . $termId;
		unset( $this->w->terms[ $termId ] );
		return true;
	}

	public function get_state() {
		return isset( $this->w->options['gc_state'] ) ? $this->w->options['gc_state'] : null;
	}

	public function put_state( $state ) {
		if ( null === $state ) {
			unset( $this->w->options['gc_state'] );
		} else {
			$this->w->options['gc_state'] = $state;
		}
		return true;
	}
}

/** Gerçek manifestlerden düzeltme katmanı geri çevrilmiş ("eski canlı") veri paketi. */
function gc_write_old_dir( $realDir, array $corr ) {
	$dir = mb6b2_temp_dir( 'gc_old' );
	mkdir( $dir, 0777, true );
	$sectors = json_decode( (string) file_get_contents( $realDir . '/sectors.manifest.json' ), true );
	$quals   = json_decode( (string) file_get_contents( $realDir . '/qualifications.manifest.json' ), true );
	$fees    = json_decode( (string) file_get_contents( $realDir . '/fees.manifest.json' ), true );
	$pub     = json_decode( (string) file_get_contents( $realDir . '/fee-publication.manifest.json' ), true );
	$added   = array();
	foreach ( $corr['added_sectors'] as $a ) {
		$added[] = $a['slug'];
	}
	$records = array();
	foreach ( $sectors['records'] as $r ) {
		if ( in_array( $r['slug'], $added, true ) ) {
			continue;
		}
		foreach ( $corr['sector_field_changes'] as $c ) {
			if ( $c['slug'] === $r['slug'] ) {
				$r[ $c['field'] ] = $c['from'];
			}
		}
		$records[] = $r;
	}
	$sectors['records'] = $records;
	$sectors['count']   = count( $records );
	$qc                 = array();
	foreach ( $corr['qualification_group_changes'] as $c ) {
		$qc[ $c['source_key'] ] = $c['from'];
	}
	foreach ( $quals['records'] as $i => $r ) {
		if ( isset( $qc[ $r['source_key'] ] ) ) {
			$quals['records'][ $i ]['sector_slugs'] = $qc[ $r['source_key'] ];
		}
	}
	$fc = array();
	foreach ( $corr['fee_group_changes'] as $c ) {
		$fc[ $c['source_key'] ] = $c['from'];
	}
	foreach ( $fees['records'] as $i => $r ) {
		if ( isset( $fc[ $r['source_key'] ] ) ) {
			$fees['records'][ $i ]['sector_slug'] = $fc[ $r['source_key'] ];
		}
	}
	foreach ( $pub['records'] as $i => $row ) {
		$pub['records'][ $i ]['record_sha256'] = MaviBelge_Core_Import_Hash::hash( $fees['records'][ $i ] );
		$pub['records'][ $i ]['notes']         = array_values( array_diff( $row['notes'], array( 'approval_carried_over_group_correction' ) ) );
	}
	$flags = JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE;
	file_put_contents( $dir . '/sectors.manifest.json', json_encode( $sectors, $flags ) );
	file_put_contents( $dir . '/qualifications.manifest.json', json_encode( $quals, $flags ) );
	file_put_contents( $dir . '/fees.manifest.json', json_encode( $fees, $flags ) );
	file_put_contents( $dir . '/fee-publication.manifest.json', json_encode( $pub, $flags ) );
	copy( $realDir . '/tariff-group-corrections.json', $dir . '/tariff-group-corrections.json' );
	return $dir;
}

/** Dünyayı verilen veri paketine + görsel eşlemesine bağlar (aynı dünya, yeni servisler). */
function gc_bind( $env, $dir, array $map ) {
	$env->dir     = $dir;
	$env->repo    = new MB_Fake_World_Repository( $env->world, $map );
	$env->dryRun  = new MaviBelge_Core_Import_Dry_Run_Service( $env->repo, $dir );
	$env->apply   = new MaviBelge_Core_Import_Apply_Service( $env->dryRun, $env->writer, $env->tx, $env->store, $env->audit );
	$env->gcStore = isset( $env->gcStore ) ? $env->gcStore : new MB_GC_Fake_Store( $env->world );
	$env->bumps   = isset( $env->bumps ) ? $env->bumps : 0;
	$env->gc      = new MaviBelge_Core_Import_Group_Correction(
		$env->dryRun, $env->writer, $env->gcStore, $env->tx, $env->store, $env->audit,
		function () use ( $dir ) {
			return MaviBelge_Core_Import_Manifest_Loader::load_all( $dir );
		},
		function () use ( $dir ) {
			return MaviBelge_Core_Import_Manifest_Loader::load_group_corrections( $dir );
		},
		function () use ( $env ) {
			++$env->bumps;
		}
	);
	$env->publisher = new MaviBelge_Core_Import_Fee_Publisher(
		$env->dryRun, $env->writer, $env->tx, $env->store, $env->audit,
		function () {
			return null;
		},
		function () use ( $dir ) {
			return MaviBelge_Core_Import_Manifest_Loader::load_fee_publication( $dir );
		}
	);
	return $env;
}

/** Eski canlı durum: içe aktarma + 0.5.6 yeterlilik hash biçimi + 103 ücret yayında. */
function gc_old_world( $oldDir, array $attach, array $oldMap ) {
	$env                     = mb_fake_apply_env( $oldDir );
	$env->world->attachments = $attach;
	gc_bind( $env, $oldDir, $oldMap );
	$ok = true;
	foreach ( array( 'sectors', 'qualifications', 'all' ) as $stage ) {
		$p  = $env->apply->preview( $stage );
		$r  = $env->apply->apply( $stage, $p['plan_digest'], null, 1 );
		$ok = $ok && true === $r['ok'] && 'completed' === $r['status'];
	}
	foreach ( $env->world->posts as $id => $p ) {
		if ( 'mb_yeterlilik' !== $p['post_type'] ) {
			continue;
		}
		$look = $env->repo->find_target_by_source_key( 'qualification', $p['meta']['_mb_import_source_key'] );
		$env->world->posts[ $id ]['meta']['_mb_last_applied_hash'] = MaviBelge_Core_Import_Hash::hash( MaviBelge_Core_Import_Managed_Fields::legacy_qualification_hash_input( $look['current_managed_fields'] ) );
	}
	for ( $i = 0; $i < 20; $i++ ) {
		$pv = $env->publisher->preview();
		if ( ! $pv['ok'] || 0 === $pv['summary']['ready'] ) {
			break;
		}
		$env->publisher->activate( $pv['plan_digest'], $pv['summary']['ready'] );
	}
	$env->oldOk = $ok;
	return $env;
}

function gc_post_by_key( MB_Fake_World $w, $key ) {
	foreach ( $w->posts as $id => $p ) {
		if ( isset( $p['meta']['_mb_import_source_key'] ) && $p['meta']['_mb_import_source_key'] === $key ) {
			return $id;
		}
	}
	return null;
}

function gc_term_by_slug( MB_Fake_World $w, $slug ) {
	foreach ( $w->terms as $id => $t ) {
		if ( $t['slug'] === $slug ) {
			return $id;
		}
	}
	return null;
}

function gc_snapshot( MB_Fake_World $w ) {
	return md5( serialize( array( $w->terms, $w->posts, $w->options, $w->audit, $w->runs ) ) );
}

/** Ücret kaydının grup/taban/işaret DIŞINDAKİ hâli (ad, fiyat, seçenek, düzey, kod, durum). */
function gc_fee_rest( array $p ) {
	unset( $p['meta']['_mb_sector_slug'], $p['meta']['_mb_last_applied_hash'], $p['meta']['_mb_fee_publication_marker'] );
	return $p;
}

$gc_old_dir = gc_write_old_dir( $gc_real, $gc_corr );

/* ---------------------------------------------------------------- saf yardımcılar + belge */

mb_test( 'Grup düzeltme: ücret kimlik grubu yalnız kayıtlı anahtar + düzeltilmiş grupta eski gruba döner; diğer her durumda kaydın grubu',
	'enerji' === $GC::fee_identity_group( 'fee:enerji:3:elektrik-tesisatcisi', 'elektrik' )
	&& 'is-makineleri' === $GC::fee_identity_group( 'fee:is-makineleri:3:liman-rtg-operatoru', 'lojistik' )
	&& 'lojistik' === $GC::fee_identity_group( 'fee:enerji:3:elektrik-tesisatcisi', 'lojistik' )
	&& 'elektrik' === $GC::fee_identity_group( 'fee:enerji:4:buhar-kazani-operatoru', 'elektrik' )
	&& 'enerji' === $GC::fee_identity_group( 'fee:enerji:4:buhar-kazani-operatoru', 'enerji' ) );
mb_test( 'Grup düzeltme: doğal anahtar grupları — düzeltilen kayıtta eski+yeni, kayıtlı olmayanda yalnız segment',
	array( 'enerji', 'elektrik' ) === $GC::fee_natural_key_groups( 'fee:enerji:3:elektrik-tesisatcisi', 'enerji' )
	&& array( 'elektrik' ) === $GC::fee_natural_key_groups( 'fee:enerji:3:elektrik-tesisatcisi', 'elektrik' )
	&& array( 'is-makineleri' ) === $GC::fee_natural_key_groups( 'fee:is-makineleri:3:kule-vinc-operatoru', 'is-makineleri' ) );
mb_test( 'Grup düzeltme: onay ifadeleri sabit biçimli; geçersiz özet/mod null',
	'GRUP DUZELT ' . str_repeat( 'a', 12 ) === $GC::confirm_phrase( 'apply', str_repeat( 'a', 64 ) )
	&& 'GRUP DUZELTME GERI AL ' . str_repeat( 'b', 12 ) === $GC::confirm_phrase( 'rollback', str_repeat( 'b', 64 ) )
	&& null === $GC::confirm_phrase( 'apply', 'abc' ) && null === $GC::confirm_phrase( 'x', str_repeat( 'a', 64 ) ) );

$gc_doc_ok = $GC::validate_document( $gc_corr );
mb_test( 'Grup düzeltme: GERÇEK tariff-group-corrections.json eklenti sabitleriyle BİREBİR (15 ücret, 15 yeterlilik, Elektrik eklenir, 5 sektörün alan değişikliği)',
	true === $gc_doc_ok['ok'] && 15 === count( $gc_corr['fee_group_changes'] ) && 15 === count( $gc_corr['qualification_group_changes'] )
	&& array( 'elektrik' ) === array_keys( $gc_doc_ok['added'] ) && array( 'enerji', 'is-makineleri', 'lojistik', 'makine', 'metal' ) === array_keys( $gc_doc_ok['sector_changes'] ) );
$gc_mut = function ( callable $m ) use ( $gc_corr, $GC ) {
	$d = $gc_corr;
	$d = $m( $d );
	return $GC::validate_document( $d )['ok'];
};
mb_test( 'Grup düzeltme: belge sabitlerden saparsa (ücret hedefi, eksik/fazla kayıt, sürüm, yeterlilik grubu, fazladan alan) fail-closed',
	false === $gc_mut( function ( $d ) {
		$d['fee_group_changes'][0]['to'] = 'is-makineleri';
		return $d;
	} )
	&& false === $gc_mut( function ( $d ) {
		array_pop( $d['fee_group_changes'] );
		return $d;
	} )
	&& false === $gc_mut( function ( $d ) {
		$d['correction_version'] = '2026-12-09.2';
		return $d;
	} )
	&& false === $gc_mut( function ( $d ) {
		foreach ( $d['qualification_group_changes'] as $i => $q ) {
			if ( 'qualification:12UY0061-3/04' === $q['source_key'] ) {
				$d['qualification_group_changes'][ $i ]['to'] = array( 'lojistik' );
			}
		}
		return $d;
	} )
	&& false === $gc_mut( function ( $d ) {
		$d['extra'] = 1;
		return $d;
	} )
	&& false === $gc_mut( function ( $d ) {
		$d['fee_group_changes'][] = $d['fee_group_changes'][0];
		return $d;
	} ) );

/* ---------------------------------------------------------------- eski canlı dünya */

$G = gc_old_world( $gc_old_dir, $gc_attach, $gc_old_map );
$gc_old_pub = $G->publisher->preview();
mb_test( 'Grup düzeltme kurulum: eski veri (14 sektör, 83 yeterlilik, 103 ücret) içe aktarıldı ve 103 ücret yayında (yayıncı işaretiyle)',
	true === $G->oldOk && 14 === count( $G->world->terms ) && 83 === count( $G->world->posts_of_type( 'mb_yeterlilik', true ) ) && 103 === count( $G->world->posts_of_type( 'mb_ucret', true ) )
	&& 103 === $gc_old_pub['summary']['published'] && 103 === $gc_old_pub['summary']['deactivatable'] );

// Eski veri paketiyle (düzeltme taşımayan manifest) araç hiçbir şey yapmaz.
$gc_stale = $G->gc->preview();
mb_test( 'Grup düzeltme: eski (düzeltilmemiş) veri paketi -> manifest_not_corrected, plan yok',
	false === $gc_stale['ok'] && 'manifest_not_corrected' === $gc_stale['error_code'] && null === $gc_stale['plan_digest'] );

// Yönetici düzenlemesi: bir düzeltilen ücretin fiyatı paneldeki değerle değiştirilir (import sonrası).
$gc_edit_key = 'fee:enerji:3:elektrik-tesisatcisi';
$gc_edit_id  = gc_post_by_key( $G->world, $gc_edit_key );
$G->world->posts[ $gc_edit_id ]['meta']['_mb_price_options'][0]['amount_kurus'] = 1250000;

// Yeni veri paketi (GERÇEK düzeltilmiş manifestler) + yeniden kaydedilmiş görsel eşlemesi.
gc_bind( $G, $gc_real, $gc_new_map );

$gc_before_pv = gc_snapshot( $G->world );
$gc_pv        = $G->gc->preview();
mb_test( 'Grup düzeltme önizleme: SALT OKUNUR (dünya, option, audit, run değişmez; yazma günlüğü boş)',
	gc_snapshot( $G->world ) === $gc_before_pv && array() === array_filter( $G->world->writeLog, function ( $l ) {
		return 0 === strpos( $l, 'gc_' );
	} ) );
$gc_status = array();
foreach ( $gc_pv['rows'] as $r ) {
	$gc_status[ $r['source_key'] ] = $r;
}
mb_test( 'Grup düzeltme önizleme: 36 satır (1 yeni grup + 5 grup alanı + 15 yeterlilik + 15 ücret), engel 0, uygulanacak 36',
	true === $gc_pv['ok'] && 36 === $gc_pv['summary']['total'] && 0 === $gc_pv['summary']['blocked'] && 36 === $gc_pv['summary']['ready']
	&& 6 === $gc_pv['summary']['by_type']['sector'] && 15 === $gc_pv['summary']['by_type']['qualification'] && 15 === $gc_pv['summary']['by_type']['fee']
	&& 1 === preg_match( '/^[0-9a-f]{64}$/', $gc_pv['plan_digest'] ) );
mb_test( 'Grup düzeltme önizleme: kayıt ID\'si, eski/yeni grup ve taban hash taşır; Elektrik "create", Mobil Vinç (12UY0061-3/04) iki grupta',
	'create' === $gc_status['sector:elektrik']['action'] && null === $gc_status['sector:elektrik']['target_id']
	&& array( 'is-makineleri' ) === $gc_status['qualification:12UY0061-3/04']['from'] && array( 'is-makineleri', 'lojistik' ) === $gc_status['qualification:12UY0061-3/04']['to']
	&& 'is-makineleri' === $gc_status['fee:is-makineleri:3:liman-rtg-operatoru']['from'] && 'lojistik' === $gc_status['fee:is-makineleri:3:liman-rtg-operatoru']['to']
	&& is_int( $gc_status['fee:is-makineleri:3:liman-rtg-operatoru']['target_id'] ) && 1 === preg_match( '/^[0-9a-f]{64}$/', $gc_status['fee:is-makineleri:3:liman-rtg-operatoru']['new_hash'] ) );
mb_test( 'Grup düzeltme önizleme: değişen alanlar YALNIZ grup alanı (ücret sector_slug, yeterlilik sector_term_ids, Enerji açıklama+ikon+görsel); yayıncı işaretli ücrette işaret yeni özete bağlanacak',
	array( 'sector_slug' ) === $gc_status['fee:is-makineleri:3:liman-rtg-operatoru']['detail']['changed_fields'] && true === $gc_status['fee:is-makineleri:3:liman-rtg-operatoru']['detail']['marker_rebind']
	&& array( 'sector_term_ids' ) === $gc_status['qualification:12UY0061-3/04']['detail']['changed_fields'] && array( 'description', 'icon_key', 'image_attachment_id' ) === $gc_status['sector:enerji']['detail']['changed_fields']
	&& array( 'description' ) === $gc_status['sector:makine']['detail']['changed_fields'] );
mb_test( 'Grup düzeltme önizleme: yönetici fiyat düzenlemesi olan ücret "ready_local_edits" (düzenleme ezilmeyecek), diğerleri "ready"',
	'ready_local_edits' === $gc_status[ $gc_edit_key ]['status'] && 'ready' === $gc_status['fee:enerji:3:elektrik-pano-montajcisi']['status']
	&& 'ready' === $gc_status['qualification:15UY0241-3']['status'] );

/* ---------------------------------------------------------------- engeller: hiçbiri yarım uygulanmaz */

$gc_moved_id = gc_post_by_key( $G->world, 'fee:makine:3:metal-kesimci' );
$G->world->posts[ $gc_moved_id ]['meta']['_mb_sector_slug'] = 'metalurji';
$gc_bpv = $G->gc->preview();
$gc_bsnap = gc_snapshot( $G->world );
$gc_bres = $G->gc->apply_correction( $gc_bpv['plan_digest'] );
mb_test( 'Grup düzeltme engel: elle başka gruba taşınmış ücret -> group_differs; uygulama blocked_rows ile reddedilir, HİÇBİR kayıt yazılmaz',
	1 === $gc_bpv['summary']['blocked'] && false === $gc_bres['ok'] && 'blocked_rows' === $gc_bres['error_code'] && gc_snapshot( $G->world ) === $gc_bsnap );
$G->world->posts[ $gc_moved_id ]['meta']['_mb_sector_slug'] = 'makine';
$gc_bsnap = gc_snapshot( $G->world );

$gc_bad_digest = $G->gc->apply_correction( str_repeat( 'c', 64 ) );
mb_test( 'Grup düzeltme: önizleme özeti eşleşmezse confirmation_mismatch; yazma yok',
	false === $gc_bad_digest['ok'] && 'confirmation_mismatch' === $gc_bad_digest['error_code'] && gc_snapshot( $G->world ) === $gc_bsnap );
$G->store->locked = true;
$gc_locked = $G->gc->apply_correction( $gc_pv['plan_digest'] );
$G->store->locked = false;
mb_test( 'Grup düzeltme: import kilidi başkasındaysa locked; yazma yok', false === $gc_locked['ok'] && 'locked' === $gc_locked['error_code'] && gc_snapshot( $G->world ) === $gc_bsnap );

$G->audit->failEvents = array( MaviBelge_Core_Audit_Log::EVENT_IMPORT_GROUP_CORRECTION_APPLIED );
$gc_afail = $G->gc->apply_correction( $gc_pv['plan_digest'] );
$G->audit->failEvents = array();
mb_test( 'Grup düzeltme: audit yazılamazsa tek transaction geri alınır (audit_failed); terim/post/option ilk hâlinde, Elektrik oluşmadı',
	false === $gc_afail['ok'] && 'audit_failed' === $gc_afail['error_code'] && gc_snapshot( $G->world ) === $gc_bsnap && null === gc_term_by_slug( $G->world, 'elektrik' ) );

/* ---------------------------------------------------------------- uygula */

$gc_fee_before = array();
foreach ( $G->world->posts_of_type( 'mb_ucret', true ) as $id => $p ) {
	$gc_fee_before[ $id ] = $p;
}
$gc_qual_before = $G->world->posts_of_type( 'mb_yeterlilik', true );
$gc_terms_before = $G->world->terms;
$gc_world_before_apply = array( $G->world->terms, $G->world->posts );
$gc_res = $G->gc->apply_correction( $gc_pv['plan_digest'] );
mb_test( 'Grup düzeltme uygula: ok, 36 kayıt işlendi, önbellek geçersizleştirildi',
	true === $gc_res['ok'] && 'completed' === $gc_res['status'] && 36 === $gc_res['processed'] && $G->bumps >= 1 );

$gc_elek = gc_term_by_slug( $G->world, 'elektrik' );
$gc_ener = gc_term_by_slug( $G->world, 'enerji' );
$gc_loj  = gc_term_by_slug( $G->world, 'lojistik' );
$gc_ism  = gc_term_by_slug( $G->world, 'is-makineleri' );
$gc_slug_of = function ( $key ) use ( $G ) {
	return $G->world->posts[ gc_post_by_key( $G->world, $key ) ]['meta']['_mb_sector_slug'];
};
mb_test( 'Grup düzeltme sonrası: liman meslekleri + MHC Mobil Vinç Lojistik\'te; İş Makineleri Grubu Mobil Vinç ve kule vinç İş Makineleri\'nde',
	'lojistik' === $gc_slug_of( 'fee:is-makineleri:3:liman-rtg-operatoru' ) && 'lojistik' === $gc_slug_of( 'fee:is-makineleri:3:liman-forklift-operatoru' )
	&& 'lojistik' === $gc_slug_of( 'fee:is-makineleri:3:liman-ssg-operatoru' ) && 'lojistik' === $gc_slug_of( 'fee:is-makineleri:3:terminal-cekici-operatoru' )
	&& 'lojistik' === $gc_slug_of( 'fee:is-makineleri:3:liman-saha-istif-makineleri-operatoru-crs-ve-ecs' ) && 'lojistik' === $gc_slug_of( 'fee:is-makineleri:3:mobil-vinc-operatoru-mhc-sahil-ve-gemi-vinci' )
	&& 'is-makineleri' === $gc_slug_of( 'fee:is-makineleri:3:mobil-vinc-operatoru-is-makineleri-grubu' ) && 'is-makineleri' === $gc_slug_of( 'fee:is-makineleri:3:kule-vinc-operatoru' ) );
mb_test( 'Grup düzeltme sonrası: elektrik meslekleri Elektrik\'te; kazan meslekleri Enerji\'de kaldı; metal kesim/levha Metal\'de',
	'elektrik' === $gc_slug_of( 'fee:enerji:3:elektrik-tesisatcisi' ) && 'elektrik' === $gc_slug_of( 'fee:enerji:4:elektrik-tesisatcisi' ) && 'elektrik' === $gc_slug_of( 'fee:enerji:5:isletme-elektrik-bakimcisi' )
	&& 'elektrik' === $gc_slug_of( 'fee:enerji:3:elektrik-pano-montajcisi' ) && 'elektrik' === $gc_slug_of( 'fee:enerji:3:elektro-mekanik-montaj-iscisi' )
	&& 'enerji' === $gc_slug_of( 'fee:enerji:4:buhar-kazani-operatoru' ) && 'enerji' === $gc_slug_of( 'fee:enerji:3:sicak-su-kazani-operatoru' ) && 'enerji' === $gc_slug_of( 'fee:enerji:4:kizgin-yag-operatoru' ) && 'metal' === $gc_slug_of( 'fee:makine:3:metal-kesimci' ) && 'metal' === $gc_slug_of( 'fee:makine:4:metal-levha-isleme-tezg-h-operatoru' ) );
$gc_mv_terms = $G->world->posts[ gc_post_by_key( $G->world, 'qualification:12UY0061-3/04' ) ]['terms']['mb_sektor'];
sort( $gc_mv_terms );
$gc_mv_want = array( $gc_ism, $gc_loj );
sort( $gc_mv_want );
mb_test( 'Grup düzeltme sonrası: Mobil Vinç yeterliliği TEK kayıt, iki grup terimi (İş Makineleri + Lojistik); sahte ikinci yeterlilik yok',
	$gc_mv_want === $gc_mv_terms && 83 === count( $G->world->posts_of_type( 'mb_yeterlilik', true ) ) );
mb_test( 'Grup düzeltme sonrası: Elektrik terimi oluşturuldu (bolt, Enerji\'nin elektrikçi görseli 1005 taşındı); Enerji flame, görselsiz; terim SİLİNMEDİ (15 terim)',
	null !== $gc_elek && 'Elektrik' === $G->world->terms[ $gc_elek ]['name'] && 'bolt' === $G->world->terms[ $gc_elek ]['meta']['_mb_icon_key'] && '1005' === $G->world->terms[ $gc_elek ]['meta']['_mb_image_attachment_id']
	&& 'flame' === $G->world->terms[ $gc_ener ]['meta']['_mb_icon_key'] && '0' === $G->world->terms[ $gc_ener ]['meta']['_mb_image_attachment_id'] && 15 === count( $G->world->terms ) );

$gc_rest_ok = true;
$gc_changed = 0;
foreach ( $G->world->posts_of_type( 'mb_ucret', true ) as $id => $p ) {
	$gc_rest_ok = $gc_rest_ok && gc_fee_rest( $p ) === gc_fee_rest( $gc_fee_before[ $id ] ) && $p['status'] === $gc_fee_before[ $id ]['status'];
	$gc_changed += $p['meta']['_mb_sector_slug'] !== $gc_fee_before[ $id ]['meta']['_mb_sector_slug'] ? 1 : 0;
}
mb_test( 'Grup düzeltme sonrası: 103 ücretin ad/fiyat/seçenek/düzey/kod/KDV/basım/durum alanları AYNI; yalnız 15 ücretin grubu değişti; hiçbiri yayından kalkmadı',
	$gc_rest_ok && 15 === $gc_changed && 103 === count( $G->world->posts_of_type( 'mb_ucret', true ) ) );
mb_test( 'Grup düzeltme sonrası: yönetici fiyat düzenlemesi KORUNDU (1250000 kuruş)',
	1250000 === $G->world->posts[ $gc_edit_id ]['meta']['_mb_price_options'][0]['amount_kurus'] );

$gc_full = $G->dryRun->run_stage( 'all' )['plan'];
$gc_conf = array();
foreach ( $gc_full['entries'] as $e ) {
	if ( 'unchanged' !== $e['decision'] ) {
		$gc_conf[ $e['source_key'] ] = $e['decision'];
	}
}
mb_test( 'Grup düzeltme sonrası: TAM içe aktarma önizlemesi (201 kayıt) yalnız yönetici düzenlemesini çakışma gösterir — oluşturma/güncelleme 0; düzenleme yeni taban olarak BENİMSENMEDİ',
	201 === $gc_full['summary']['total'] && array( $gc_edit_key => 'conflict' ) === $gc_conf );

$gc_new_pub = $G->publisher->preview();
$gc_edit_incoming = null;
foreach ( $gc_full['entries'] as $e ) {
	if ( $gc_edit_key === $e['source_key'] ) {
		$gc_edit_incoming = $e['incoming_hash'];
	}
}
mb_test( 'Grup düzeltme sonrası: Faz 15 yayıncı işaretleri yeni içerik özetine bağlandı — 102 ücret "yayında + bu araçla geri alınabilir"; yönetici düzenlenen 1 ücret Faz 15 kuralıyla "not_unchanged" (yayında kalır, işareti de yeni özete bağlı)',
	true === $gc_new_pub['ok'] && 102 === $gc_new_pub['summary']['published'] && 102 === $gc_new_pub['summary']['deactivatable'] && 1 === $gc_new_pub['summary']['not_unchanged']
	&& 'publish' === $G->world->posts[ $gc_edit_id ]['status'] && MaviBelge_Core_Import_Fee_Publisher::marker( $gc_edit_key, $gc_edit_incoming ) === $G->world->posts[ $gc_edit_id ]['meta']['_mb_fee_publication_marker'] );

$gc_events = array_map( function ( $a ) {
	return $a['event'];
}, $G->world->audit );
$gc_items = 0;
foreach ( $G->world->audit as $a ) {
	if ( 'import_group_correction_applied' === $a['event'] ) {
		$gc_items += count( $a['context']['items'] );
	}
}
mb_test( 'Grup düzeltme sonrası: audit import_group_correction_applied, 36 kalem (source_key, tür, hedef, eski/yeni hash, değişen alan adları)',
	in_array( 'import_group_correction_applied', $gc_events, true ) && 36 === $gc_items );

/* ---------------------------------------------------------------- ikinci çalıştırma: no-op */

$gc_pv2 = $G->gc->preview();
$gc_snap2 = gc_snapshot( $G->world );
$gc_res2 = $G->gc->apply_correction( $gc_pv2['plan_digest'] );
mb_test( 'Grup düzeltme ikinci çalıştırma: önizleme 36 "zaten düzeltilmiş", uygulama no-op (0 kayıt), dünya ve audit DEĞİŞMEZ',
	true === $gc_pv2['ok'] && 36 === $gc_pv2['summary']['applied'] && 0 === $gc_pv2['summary']['ready'] && true === $gc_res2['ok'] && 0 === $gc_res2['processed'] && gc_snapshot( $G->world ) === $gc_snap2 );

/* ---------------------------------------------------------------- geri al */

mb_test( 'Grup düzeltme geri alma önizlemesi: kullanılabilir, 36 kayıt, engel yok',
	true === $gc_pv2['rollback']['available'] && 36 === count( $gc_pv2['rollback']['rows'] ) && 0 === $gc_pv2['rollback']['blocked'] );
$gc_rt_id = gc_post_by_key( $G->world, 'fee:is-makineleri:3:liman-rtg-operatoru' );
$G->world->posts[ $gc_rt_id ]['meta']['_mb_sector_slug'] = 'is-makineleri';
$gc_rpv = $G->gc->preview();
$gc_rsnap = gc_snapshot( $G->world );
$gc_rres = $G->gc->rollback_correction( $gc_rpv['rollback']['rollback_digest'] );
mb_test( 'Grup düzeltme geri alma: arada değişen kayıt varsa (changed_since_apply) geri alma YAPILMAZ, hiçbir şey yazılmaz',
	1 === $gc_rpv['rollback']['blocked'] && false === $gc_rres['ok'] && 'changed_since_apply' === $gc_rres['error_code'] && gc_snapshot( $G->world ) === $gc_rsnap );
$G->world->posts[ $gc_rt_id ]['meta']['_mb_sector_slug'] = 'lojistik';

$gc_rpv2 = $G->gc->preview();
$gc_rres2 = $G->gc->rollback_correction( $gc_rpv2['rollback']['rollback_digest'] );
$gc_after_rb = array( $G->world->terms, $G->world->posts );
mb_test( 'Grup düzeltme geri alma: ok (36), terim ve postlar uygulama ÖNCESİYLE birebir (eski hash biçimi, yayın işaretleri, Elektrik terimi kaldırıldı)',
	true === $gc_rres2['ok'] && 36 === $gc_rres2['processed'] && $gc_world_before_apply === $gc_after_rb && null === gc_term_by_slug( $G->world, 'elektrik' ) && null === $G->gcStore->get_state() );
mb_test( 'Grup düzeltme geri alma: audit import_group_correction_rolled_back; sonraki önizleme yeniden 36 "uygulanacak"',
	'import_group_correction_rolled_back' === end( $G->world->audit )['event'] && 36 === $G->gc->preview()['summary']['ready'] );

/* ---------------------------------------------------------------- yeniden uygula (geri alma sonrası) */

$gc_pv3 = $G->gc->preview();
$gc_res3 = $G->gc->apply_correction( $gc_pv3['plan_digest'] );
mb_test( 'Grup düzeltme: geri alma sonrası yeniden uygulama ok (36) ve sonuç ilk uygulamayla aynı grup değerleri',
	true === $gc_res3['ok'] && 36 === $gc_res3['processed'] && 'lojistik' === $gc_slug_of( 'fee:is-makineleri:3:liman-rtg-operatoru' ) && 'elektrik' === $gc_slug_of( 'fee:enerji:3:elektrik-tesisatcisi' ) );

/* ---------------------------------------------------------------- yönetici servisi (JSON) */

$gc_factory = new MaviBelge_Core_Import_Runtime_Factory(
	array(
		'manifest_dir'           => $gc_real,
		'image_map_raw'          => null,
		'repository_factory'     => function ( array $map ) use ( $G, $gc_new_map ) {
			return new MB_Fake_World_Repository( $G->world, $gc_new_map );
		},
		'writer'                 => $G->writer,
		'tx'                     => $G->tx,
		'store'                  => $G->store,
		'audit'                  => $G->audit,
		'group_correction_store' => $G->gcStore,
		'cache_bump'             => null,
	)
);
$gc_admin = new MaviBelge_Core_Import_Admin_Run_Service( $gc_factory );
$gc_apv   = $gc_admin->preview_group_correction();
mb_test( 'Grup düzeltme admin önizleme: güvenli DTO (kısa hash, etiket, değişen alan, engel, işaret), uygulanacak yoksa uygulama ifadesi null; geri alma ifadesi "GRUP DUZELTME GERI AL <12>"',
	true === $gc_apv['ok'] && 36 === count( $gc_apv['rows'] ) && null === $gc_apv['apply_phrase'] && 12 === strlen( $gc_apv['rows'][1]['stored_hash'] )
	&& array_key_exists( 'changed_fields', $gc_apv['rows'][1] ) && null === $gc_apv['rows'][1]['blocker'] && array_key_exists( 'marker_rebind', $gc_apv['rows'][1] )
	&& 0 === strpos( (string) $gc_apv['rollback_phrase'], 'GRUP DUZELTME GERI AL ' ) );
$gc_wrong = $gc_admin->rollback_group_correction( $gc_apv['rollback']['rollback_digest'], 'GRUP DUZELTME GERI AL 000000000000' );
mb_test( 'Grup düzeltme admin: yanlış onay ifadesi -> confirmation_phrase_mismatch, yazma yok', false === $gc_wrong['ok'] && 'confirmation_phrase_mismatch' === $gc_wrong['error_code'] );
