<?php
/**
 * 2026-12-16 — tarifede olup meslek kaydı olmayan meslekler (MaviBelge_Core_Import_Tariff_Occupations): önizleme yazmaz, yalnız
 * TASLAK oluşturur, ücrette yalnız bağlantı alanını değiştirir, MYK kodu üretmez, hata olursa tam geri alınır, yönetici
 * düzenlemesinden sonra geri alma reddedilir. GERÇEK fees.manifest.json ile 19 kayıt doğrulanır.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class MB_TO_Fake_Store implements MaviBelge_Core_Import_Tariff_Occupation_Store {
	public $w;
	public $sectors      = array();
	public $failCreateAt = null;
	public $failLinkAt   = null;
	public $lookupFails  = false;
	private $creates     = 0;
	private $links       = 0;

	public function __construct( MB_Fake_World $world ) {
		$this->w = $world;
	}

	public function add( $type, $status, $title, array $meta, $sector = 0 ) {
		$id                    = $this->w->nextId++;
		$this->w->posts[ $id ] = array( 'post_type' => $type, 'post_status' => $status, 'post_title' => $title, 'meta' => $meta, 'sector' => $sector );
		return $id;
	}

	public function add_fee( $name, $level, $sector, $link = 0, $status = 'publish', $record = 'active' ) {
		return $this->add( 'mb_ucret', $status, $name, array( '_mb_profession_name' => $name, '_mb_level' => $level, '_mb_sector_slug' => $sector, '_mb_record_status' => $record, '_mb_qualification_id' => $link, '_mb_fee_amount' => '14000' ) );
	}

	public function find_unlinked_fees() {
		if ( $this->lookupFails ) {
			return null;
		}
		$out = array();
		foreach ( $this->w->posts as $id => $p ) {
			if ( 'mb_ucret' === $p['post_type'] && 'publish' === $p['post_status'] && 'active' === $p['meta']['_mb_record_status'] && 0 === $p['meta']['_mb_qualification_id'] ) {
				$out[] = array( 'id' => $id, 'name' => $p['meta']['_mb_profession_name'], 'level' => $p['meta']['_mb_level'], 'sector_slug' => $p['meta']['_mb_sector_slug'] );
			}
		}
		return $out;
	}

	public function sector_term_id( $slug ) {
		return isset( $this->sectors[ $slug ] ) ? $this->sectors[ $slug ] : 0;
	}

	public function find_qualifications( $title, $level ) {
		$out = array();
		foreach ( $this->w->posts as $id => $p ) {
			if ( 'mb_yeterlilik' === $p['post_type'] && 'trash' !== $p['post_status'] && $p['post_title'] === $title && $p['meta']['_mb_level'] === $level ) {
				$out[] = $id;
			}
		}
		return $out;
	}

	public function create_draft_qualification( $title, $level, $sectorTermId ) {
		if ( ++$this->creates === $this->failCreateAt ) {
			return 'qualification_insert_failed';
		}
		return $this->add( 'mb_yeterlilik', 'draft', $title, array( '_mb_level' => $level, '_mb_record_status' => 'active' ), $sectorTermId );
	}

	public function fee_link( $feeId ) {
		return isset( $this->w->posts[ $feeId ] ) ? $this->w->posts[ $feeId ]['meta']['_mb_qualification_id'] : null;
	}

	public function set_fee_link( $feeId, $expected, $qualificationId ) {
		if ( ++$this->links === $this->failLinkAt || $this->fee_link( $feeId ) !== $expected ) {
			return false;
		}
		$this->w->posts[ $feeId ]['meta']['_mb_qualification_id'] = $qualificationId;
		return true;
	}

	public function qualification_fingerprint( $postId ) {
		return isset( $this->w->posts[ $postId ] ) ? hash( 'sha256', serialize( $this->w->posts[ $postId ] ) ) : null;
	}

	public function delete_qualification( $postId ) {
		if ( ! isset( $this->w->posts[ $postId ] ) || 'draft' !== $this->w->posts[ $postId ]['post_status'] ) {
			return false;
		}
		unset( $this->w->posts[ $postId ] );
		return true;
	}

	public function get_state() {
		return isset( $this->w->options['to_state'] ) ? $this->w->options['to_state'] : null;
	}

	public function put_state( $state ) {
		if ( null === $state ) {
			unset( $this->w->options['to_state'] );
		} else {
			$this->w->options['to_state'] = $state;
		}
		return true;
	}
}

class MB_TO_Audit implements MaviBelge_Core_Import_Audit_Sink {
	private $w;
	public $fail = false;

	public function __construct( MB_Fake_World $world ) {
		$this->w = $world;
	}

	public function ready() {
		return true;
	}

	public function record( $event, $runId, array $context ) {
		if ( $this->fail || 0 !== $runId || null === MaviBelge_Core_Import_Tariff_Occupations::audit_context( $context ) ) {
			return false;
		}
		$this->w->audit[] = array( 'event' => $event, 'context' => $context );
		return true;
	}
}

$TO     = 'MaviBelge_Core_Import_Tariff_Occupations';
$to_env = function () {
	$e        = new stdClass();
	$e->world = new MB_Fake_World();
	$e->store = new MB_TO_Fake_Store( $e->world );
	$e->tx    = new MB_Fake_Transaction( $e->world );
	$e->runs  = new MB_Fake_Run_Store( $e->world );
	$e->audit = new MB_TO_Audit( $e->world );
	$e->bumps = 0;
	$e->svc   = new MaviBelge_Core_Import_Tariff_Occupations(
		$e->store,
		$e->tx,
		$e->runs,
		$e->audit,
		function () use ( $e ) {
			++$e->bumps;
		}
	);
	return $e;
};
$to_state  = function ( $e ) {
	return array( $e->world->posts, $e->world->options, $e->world->audit );
};
$to_status = function ( array $pv ) {
	$out = array();
	foreach ( $pv['rows'] as $r ) {
		$out[ $r['fee_id'] ] = $r['status'];
	}
	return $out;
};

/* ---------------------------------------------------------------- GERÇEK tarife: 19 kayıt */

$to_fees = json_decode( (string) file_get_contents( dirname( __DIR__, 5 ) . '/data/content/fees.manifest.json' ), true );
$R       = $to_env();
$to_i    = 0;
foreach ( $to_fees['records'] as $rec ) {
	$R->store->sectors[ $rec['sector_slug'] ] = isset( $R->store->sectors[ $rec['sector_slug'] ] ) ? $R->store->sectors[ $rec['sector_slug'] ] : ++$to_i;
	$R->store->add_fee( $rec['profession_name'], (string) $rec['level'], $rec['sector_slug'], null === $rec['qualification_source_key'] ? 0 : 9999 );
}
$to_rpv    = $R->svc->preview();
$to_sector = array_count_values( array_column( $to_rpv['rows'], 'sector_slug' ) );
ksort( $to_sector );
mb_test( 'Tarife meslekleri (GERÇEK fees.manifest): 103 ücretin 19\'u bağlantısız; 19\'u da hazır; enerji 3, iş makineleri 6, lojistik 1, metal 2, tekstil 7',
	103 === count( $to_fees['records'] ) && 19 === $to_rpv['summary']['total'] && 19 === $to_rpv['summary']['ready'] && array( 'enerji' => 3, 'is-makineleri' => 6, 'lojistik' => 1, 'metal' => 2, 'tekstil' => 7 ) === $to_sector );
$to_rres = $R->svc->apply_occupations( $to_rpv['plan_digest'] );
mb_test( 'Tarife meslekleri (GERÇEK): uygulama 19 taslak; aynı adlı iki seviye (Dokuma Operatörü 3 ve 4) ayrı kayıt; kalan bağlantısız ücret 0',
	true === $to_rres['ok'] && 19 === $to_rres['processed'] && 0 === $R->svc->preview()['summary']['total'] && 1 === count( $R->store->find_qualifications( 'Dokuma Operatörü', '3' ) ) && 1 === count( $R->store->find_qualifications( 'Dokuma Operatörü', '4' ) ) );

/* ---------------------------------------------------------------- sentetik ortam */

$to_make = function () use ( $to_env ) {
	$e                 = $to_env();
	$e->store->sectors = array( 'enerji' => 7, 'metal' => 8 );
	$e->a              = $e->store->add_fee( 'Test Kazan', '3', 'enerji' );
	$e->b              = $e->store->add_fee( 'Test Yağ', '4', 'enerji' );
	$e->q              = $e->store->add( 'mb_yeterlilik', 'publish', 'Bağlı Meslek', array( '_mb_level' => '3', '_mb_myk_code' => '10UY0001-3/01' ) );
	$e->linked         = $e->store->add_fee( 'Bağlı Meslek', '3', 'metal', $e->q );
	return $e;
};
$E     = $to_make();
$to_b4 = $to_state( $E );
$to_pv = $E->svc->preview();
mb_test( 'Tarife meslekleri önizleme: yalnız bağlantısız iki ücret; bağlı ücret listede yok; HİÇBİR ŞEY yazmaz; özet deterministik',
	array( $E->a => 'ready', $E->b => 'ready' ) === $to_status( $to_pv ) && $to_b4 === $to_state( $E ) && $to_pv['plan_digest'] === $E->svc->preview()['plan_digest'] );
mb_test( 'Tarife meslekleri onay ifadesi: MESLEK EKLE / MESLEK EKLEME GERI AL; geçersiz özet ve bilinmeyen mod null',
	'MESLEK EKLE ' . substr( $to_pv['plan_digest'], 0, 12 ) === $TO::confirm_phrase( 'apply', $to_pv['plan_digest'] ) && 'MESLEK EKLEME GERI AL ' . substr( $to_pv['plan_digest'], 0, 12 ) === $TO::confirm_phrase( 'rollback', $to_pv['plan_digest'] ) && null === $TO::confirm_phrase( 'apply', 'x' ) && null === $TO::confirm_phrase( 'publish', $to_pv['plan_digest'] ) );

/* reddedilenler */
mb_test( 'Tarife meslekleri: yanlış özet confirmation_mismatch, bozuk özet invalid_confirmation; yazma yok',
	'confirmation_mismatch' === $E->svc->apply_occupations( str_repeat( 'c', 64 ) )['error_code'] && 'invalid_confirmation' === $E->svc->apply_occupations( 'x' )['error_code'] && $to_b4 === $to_state( $E ) );
$E->runs->locked    = true;
$to_locked          = $E->svc->apply_occupations( $to_pv['plan_digest'] )['error_code'];
$E->runs->locked    = false;
$E->tx->preflightOk = false;
$to_infra           = $E->svc->apply_occupations( $to_pv['plan_digest'] )['error_code'];
$E->tx->preflightOk = true;
mb_test( 'Tarife meslekleri: kilit tutuluyorsa locked; transaction ön kontrolü başarısızsa infrastructure_unavailable; yazma yok', 'locked' === $to_locked && 'infrastructure_unavailable' === $to_infra && $to_b4 === $to_state( $E ) );
$E->store->add_fee( 'Sonradan Eklenen', '4', 'enerji' );
mb_test( 'Tarife meslekleri: önizlemeden sonra katalog değişirse confirmation_mismatch', 'confirmation_mismatch' === $E->svc->apply_occupations( $to_pv['plan_digest'] )['error_code'] );

/* hata enjeksiyonu: her adımda tam geri alma */
$to_inject = function ( $set ) use ( $to_make, $to_state ) {
	$e  = $to_make();
	$b4 = $to_state( $e );
	$set( $e );
	$r = $e->svc->apply_occupations( $e->svc->preview()['plan_digest'] );
	return array( $r['ok'], $r['error_code'], $b4 === $to_state( $e ) );
};
mb_test( 'Tarife meslekleri hata: 2. meslek yazılamazsa / 2. ücret bağlanamazsa / audit veya commit başarısızsa TAMAMI geri alınır',
	array( false, 'qualification_insert_failed', true ) === $to_inject( function ( $e ) {
		$e->store->failCreateAt = 2;
	} )
	&& array( false, 'fee_link_failed', true ) === $to_inject( function ( $e ) {
		$e->store->failLinkAt = 2;
	} )
	&& array( false, 'audit_failed', true ) === $to_inject( function ( $e ) {
		$e->audit->fail = true;
	} )
	&& array( false, 'commit_failed', true ) === $to_inject( function ( $e ) {
		$e->tx->failCommit = true;
	} ) );

/* başarılı uygulama */
$E      = $to_make();
$to_b4  = $to_state( $E );
$to_fee = $E->world->posts[ $E->a ];
$to_pv  = $E->svc->preview();
$to_res = $E->svc->apply_occupations( $to_pv['plan_digest'] );
$to_qid = $E->store->fee_link( $E->a );
$to_new = $E->world->posts[ $to_qid ];
$to_fee['meta']['_mb_qualification_id'] = $to_qid;
mb_test( 'Tarife meslekleri uygulama: TASLAK meslek, ücretin adı/seviyesi/sektörü, Kayıt Durumu aktif, MYK kodu YOK',
	true === $to_res['ok'] && 2 === $to_res['processed'] && 'draft' === $to_new['post_status'] && 'Test Kazan' === $to_new['post_title'] && '3' === $to_new['meta']['_mb_level'] && 7 === $to_new['sector'] && 'active' === $to_new['meta']['_mb_record_status'] && ! isset( $to_new['meta']['_mb_myk_code'] ) );
mb_test( 'Tarife meslekleri uygulama: ücrette YALNIZ bağlantı alanı değişir; zaten bağlı ücret ve mesleği aynı; audit 2 öğe; önbellek geçersizleşti',
	$to_fee === $E->world->posts[ $E->a ] && $to_b4[0][ $E->linked ] === $E->world->posts[ $E->linked ] && $to_b4[0][ $E->q ] === $E->world->posts[ $E->q ] && 'import_tariff_occupations_applied' === end( $E->world->audit )['event'] && 2 === count( end( $E->world->audit )['context']['items'] ) && 1 === $E->bumps );
$to_s2  = $to_state( $E );
$to_pv2 = $E->svc->preview();
$to_r2  = $E->svc->apply_occupations( $to_pv2['plan_digest'] );
mb_test( 'Tarife meslekleri ikinci çalıştırma: bağlantısız ücret kalmaz, uygulama no-op', 0 === $to_pv2['summary']['total'] && true === $to_r2['ok'] && 0 === $to_r2['processed'] && $to_s2 === $to_state( $E ) );

/* geri alma */
$E->world->posts[ $to_qid ]['meta']['_mb_myk_code'] = '11UY0099-3';
$to_pv3 = $E->svc->preview();
mb_test( 'Tarife meslekleri geri alma: yönetici MYK kodu girdiyse changed_since_apply, hiçbir şey silinmez',
	1 === $to_pv3['rollback']['blocked'] && 'changed_since_apply' === $E->svc->rollback_occupations( $to_pv3['rollback']['rollback_digest'] )['error_code'] && isset( $E->world->posts[ $to_qid ] ) );
$E->world->posts = $to_s2[0];
$E->world->posts[ $E->b ]['meta']['_mb_qualification_id'] = $E->q;
mb_test( 'Tarife meslekleri geri alma: ücret sonradan başka mesleğe bağlandıysa da reddedilir', 1 === $E->svc->preview()['rollback']['blocked'] );
$E->world->posts = $to_s2[0];
$to_pv4          = $E->svc->preview();
mb_test( 'Tarife meslekleri geri alma: yanlış özet reddedilir', 'confirmation_mismatch' === $E->svc->rollback_occupations( str_repeat( 'd', 64 ) )['error_code'] );
$to_rb = $E->svc->rollback_occupations( $to_pv4['rollback']['rollback_digest'] );
mb_test( 'Tarife meslekleri geri alma: yazılar BİREBİR eski hâline döner, durum silinir, audit kaydı yazılır; ikinci geri alma nothing_to_rollback',
	true === $to_rb['ok'] && 2 === $to_rb['processed'] && $to_b4[0] === $E->world->posts && null === $E->store->get_state() && 'import_tariff_occupations_rolled_back' === end( $E->world->audit )['event'] && 'nothing_to_rollback' === $E->svc->rollback_occupations( $to_pv4['rollback']['rollback_digest'] )['error_code'] );

/* atlananlar */
$E      = $to_make();
$to_qx  = $E->store->add( 'mb_yeterlilik', 'draft', 'Elle Eklenen', array( '_mb_level' => '3' ) );
$to_exp = array(
	$E->a => 'ready',
	$E->b => 'ready',
	$E->store->add_fee( 'Elle Eklenen', '3', 'metal' ) => 'existing',
	$E->store->add_fee( 'Elle Eklenen', '4', 'metal' ) => 'ready',
	$E->store->add_fee( 'Çift Ücret', '3', 'metal' )   => 'duplicate_fee',
	$E->store->add_fee( 'Çift Ücret', '3', 'enerji' )  => 'duplicate_fee',
	$E->store->add_fee( 'Sektörsüz', '3', 'yok' )      => 'sector_missing',
	$E->store->add_fee( '', '3', 'metal' )             => 'invalid_fee',
	$E->store->add_fee( 'Seviyesiz', '9', 'metal' )    => 'invalid_fee',
);
$E->store->add_fee( 'Taslak Ücret', '3', 'metal', 0, 'draft' );
$E->store->add_fee( 'Pasif Ücret', '3', 'metal', 0, 'publish', 'inactive' );
$to_pv5 = $E->svc->preview();
$to_r5  = $E->svc->apply_occupations( $to_pv5['plan_digest'] );
$to_pv6 = $E->svc->preview();
mb_test( 'Tarife meslekleri atlananlar: aynı ad+seviyede meslek, çift ücret, sektörsüz, adsız/seviyesiz atlanır; taslak/pasif ücret listelenmez; yalnız hazırlar (3) işlenir',
	$to_exp === $to_status( $to_pv5 ) && 3 === $to_pv5['summary']['ready'] && 6 === $to_pv5['summary']['skipped'] && 3 === $to_r5['processed'] && $to_qx === $to_pv5['rows'][2]['existing_id'] && 6 === $to_pv6['summary']['total'] && 0 === $to_pv6['summary']['ready'] );
$E->store->lookupFails = true;
mb_test( 'Tarife meslekleri: ücret sorgusu başarısızsa lookup_failed; uygulama reddedilir', 'lookup_failed' === $E->svc->preview()['error_code'] && false === $E->svc->apply_occupations( str_repeat( 'e', 64 ) )['ok'] );
$E->store->lookupFails         = false;
$E->world->options['to_state'] = array( 'bozuk' => 1 );
$E->store->add_fee( 'Yeni Ücret', '3', 'metal' );
mb_test( 'Tarife meslekleri: geri alma durumu okunamıyorsa üzerine yazılmaz (state_unreadable)', 'state_unreadable' === $E->svc->apply_occupations( $E->svc->preview()['plan_digest'] )['error_code'] && array( 'bozuk' => 1 ) === $E->store->get_state() );

/* audit bağlamı kapalı */
$to_item = array( 'decision' => 'create', 'qualification_id' => 5, 'fee_id' => 6 );
mb_test( 'Tarife meslekleri audit bağlamı: geçerli öğe kabul; ad alanı, yanlış karar, sıfır kimlik, boş liste, fazla anahtar reddedilir',
	null !== $TO::audit_context( array( 'batch_no' => 0, 'items' => array( $to_item ) ) )
	&& null === $TO::audit_context( array( 'batch_no' => 0, 'items' => array( $to_item + array( 'name' => 'x' ) ) ) )
	&& null === $TO::audit_context( array( 'batch_no' => 0, 'items' => array( array_merge( $to_item, array( 'decision' => 'update' ) ) ) ) )
	&& null === $TO::audit_context( array( 'batch_no' => 0, 'items' => array( array_merge( $to_item, array( 'fee_id' => 0 ) ) ) ) )
	&& null === $TO::audit_context( array( 'batch_no' => 0, 'items' => array() ) )
	&& null === $TO::audit_context( array( 'batch_no' => 0, 'items' => array( $to_item ), 'path' => 'x' ) ) );
$to_g = MaviBelge_Core_Import_Admin_Gates::ACTIONS;
mb_test( 'Tarife meslekleri kapıları: önizleme read, uygula/geri al run; durum option\'ı uninstall kapsamında',
	'read' === $to_g['preview_tariff_occupations']['level'] && 'run' === $to_g['apply_tariff_occupations']['level'] && 'run' === $to_g['rollback_tariff_occupations']['level'] && in_array( MaviBelge_Core_Import_WP_Tariff_Occupation_Store::STATE_OPTION, MaviBelge_Core_Uninstall_Scope::OPTIONS, true ) );
