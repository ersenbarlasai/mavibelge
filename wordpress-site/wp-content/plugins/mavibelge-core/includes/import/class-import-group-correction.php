<?php
/**
 * 2026-12-09 — MESLEK GRUBU (fiyat tarifesi grubu) DÜZELTMESİ: mevcut WordPress verisinde YALNIZ grup alanlarını değiştiren
 * dar bakım aracı (önizleme / uygula / geri al). Tüm ücretleri yeniden içe aktarmaz.
 *
 * Müşteri talimatı: "MESLEK GRUPLARI YANLIŞ. FİYAT BİLGİSİNDEKİ GRUPLARA GÖRE YAPILACAK. İŞ MAKİNESİNDE LİMAN MESLEKLERİ,
 * ENERJİDE ELEKTRİK MESLEKLERİ MEVCUT." Düzeltmenin tek kaynağı sürümlü `data/content/tariff-group-corrections.json`
 * (tools/import/build-manifest.js bunu dondurulmuş kaynağın üstüne uygular). Bu sınıf aynı kararı sabitlerde de taşır;
 * dosya sabitlerle BİREBİR değilse hiçbir şey yapılmaz (fail-closed). Tarife grubu MYK'nın resmî sektörü DEĞİLDİR.
 *
 * Kapsam (kapalı): 15 ücretin `sector_slug`'ı, 15 yeterliliğin `mb_sektor` terimleri (12UY0061-3/04 Mobil Vinç iki grupta),
 * yeni "Elektrik" sektör terimi (oluşturma), 5 sektörün açıklaması + Enerji ikon/görseli. source_key kimlikleri DEĞİŞMEZ.
 *
 * Kayıt başına kural (önizlemede satır durumu):
 *  - `ready`              : mevcut grup = eski grup ve saklı taban hash'i, yeni manifest kaydının ESKİ gruplu izdüşümüne eşit
 *                           (yani import'un son yazdığı içerik bu kayıt; yalnız grup değişecek).
 *  - `ready_local_edits`  : `ready` + başka yönetilen alanlarda yönetici değişikliği var. Yalnız grup alanı yazılır; yönetici
 *                           değişikliği EZİLMEZ ve yeni taban olarak BENİMSENMEZ (sonraki önizlemede `conflict` görünür kalır).
 *  - `applied`            : grup zaten yeni değerde ve taban hash'i yeni izdüşüme eşit (ikinci çalıştırma no-op).
 *  - engeller             : `not_found`, `target_invalid`, `group_differs` (grup ne eski ne yeni), `base_unrecognized`
 *                           (taban hash'i tanınmıyor), `slug_taken` (Elektrik slug'ı import dışı bir terimde),
 *                           `dependency_unresolved` (grup terimi bulunamadı).
 * Herhangi bir engel varsa uygulama YAPILMAZ (hepsi ya da hiçbiri: Mobil Vinç yeterliliği/ücretleri yarım kalmaz).
 *
 * Güvenlik: onay özeti (`plan_digest`) her satırın kimlik/hedef/durum/mevcut ve saklı hash/eski-yeni değerini kapsar; ifade
 * `GRUP DUZELT <özet ilk 12>` / `GRUP DUZELTME GERI AL <özet ilk 12>`. Tek transaction (yazma -> katı readback -> audit ->
 * commit), import kilidi, çözülmemiş import run'ı varken çalışmaz. Ücret yayın durumu (`post_status`/`_mb_record_status`)
 * DEĞİŞMEZ; araçla etkinleştirilmiş ücretin yayın işareti yeni içerik özetine yeniden bağlanır (geri alınabilirlik korunur).
 * Geri alma yalnız bu uygulamanın yazdığı değerler o zamandan beri DEĞİŞMEMİŞSE çalışır ve yalnız bu alanları geri yazar.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class MaviBelge_Core_Import_Group_Correction {

	const CORRECTION_VERSION = '2026-12-09.1';
	const DOCUMENT_SCHEMA    = '1.0.0';
	const DOCUMENT_TYPE      = 'tariff_group_corrections';
	const PLAN_SCHEMA        = 'mavibelge-group-correction-plan/1';
	const ROLLBACK_SCHEMA    = 'mavibelge-group-correction-rollback/1';
	const STATE_SCHEMA       = 'mavibelge-group-correction-state/1';
	const FILE_LABEL         = 'tariff-group-corrections.json';

	/** Grubu düzeltilen ücretler: source_key (DEĞİŞMEZ kimlik; ilk segment eski grup) => from/to. */
	const FEE_GROUP_CHANGES = array(
		'fee:is-makineleri:3:mobil-vinc-operatoru-mhc-sahil-ve-gemi-vinci' => array( 'from' => 'is-makineleri', 'to' => 'lojistik' ),
		'fee:is-makineleri:3:liman-rtg-operatoru'                          => array( 'from' => 'is-makineleri', 'to' => 'lojistik' ),
		'fee:is-makineleri:3:liman-forklift-operatoru'                     => array( 'from' => 'is-makineleri', 'to' => 'lojistik' ),
		'fee:is-makineleri:3:liman-saha-istif-makineleri-operatoru-crs-ve-ecs' => array( 'from' => 'is-makineleri', 'to' => 'lojistik' ),
		'fee:is-makineleri:3:liman-ssg-operatoru'                          => array( 'from' => 'is-makineleri', 'to' => 'lojistik' ),
		'fee:is-makineleri:3:terminal-cekici-operatoru'                    => array( 'from' => 'is-makineleri', 'to' => 'lojistik' ),
		'fee:enerji:5:isletme-elektrik-bakimcisi'                          => array( 'from' => 'enerji', 'to' => 'elektrik' ),
		'fee:enerji:3:elektrik-pano-montajcisi'                            => array( 'from' => 'enerji', 'to' => 'elektrik' ),
		'fee:enerji:3:elektrik-tesisatcisi'                                => array( 'from' => 'enerji', 'to' => 'elektrik' ),
		'fee:enerji:4:elektrik-tesisatcisi'                                => array( 'from' => 'enerji', 'to' => 'elektrik' ),
		'fee:enerji:3:elektro-mekanik-montaj-iscisi'                       => array( 'from' => 'enerji', 'to' => 'elektrik' ),
		'fee:makine:3:metal-kesimci'                                       => array( 'from' => 'makine', 'to' => 'metal' ),
		'fee:makine:4:metal-kesim-operatoru'                               => array( 'from' => 'makine', 'to' => 'metal' ),
		'fee:makine:3:metal-levha-isleme-tezg-h-iscisi'                    => array( 'from' => 'makine', 'to' => 'metal' ),
		'fee:makine:4:metal-levha-isleme-tezg-h-operatoru'                 => array( 'from' => 'makine', 'to' => 'metal' ),
	);

	/** Grubu düzeltilen yeterlilikler: source_key => from/to (sıralı listeler). Mobil Vinç tek yeterlilik, iki grup. */
	const QUALIFICATION_GROUP_CHANGES = array(
		'qualification:12UY0083-3/02' => array( 'from' => array( 'makine' ), 'to' => array( 'metal' ) ),
		'qualification:12UY0084-4/02' => array( 'from' => array( 'makine' ), 'to' => array( 'metal' ) ),
		'qualification:12UY0086-3/02' => array( 'from' => array( 'makine' ), 'to' => array( 'metal' ) ),
		'qualification:12UY0087-4/02' => array( 'from' => array( 'makine' ), 'to' => array( 'metal' ) ),
		'qualification:12UY0061-3/04' => array( 'from' => array( 'is-makineleri' ), 'to' => array( 'is-makineleri', 'lojistik' ) ),
		'qualification:12UY0088-3/04' => array( 'from' => array( 'is-makineleri' ), 'to' => array( 'lojistik' ) ),
		'qualification:17UY0268-3'    => array( 'from' => array( 'is-makineleri' ), 'to' => array( 'lojistik' ) ),
		'qualification:12UY0064-3'    => array( 'from' => array( 'is-makineleri' ), 'to' => array( 'lojistik' ) ),
		'qualification:17UY0269-3'    => array( 'from' => array( 'is-makineleri' ), 'to' => array( 'lojistik' ) ),
		'qualification:15UY0221-3'    => array( 'from' => array( 'is-makineleri' ), 'to' => array( 'lojistik' ) ),
		'qualification:12UY0075-3'    => array( 'from' => array( 'enerji' ), 'to' => array( 'elektrik' ) ),
		'qualification:15UY0241-3'    => array( 'from' => array( 'enerji' ), 'to' => array( 'elektrik' ) ),
		'qualification:15UY0241-4'    => array( 'from' => array( 'enerji' ), 'to' => array( 'elektrik' ) ),
		'qualification:15UY0206-3'    => array( 'from' => array( 'enerji' ), 'to' => array( 'elektrik' ) ),
		'qualification:13UY0121-5'    => array( 'from' => array( 'enerji' ), 'to' => array( 'elektrik' ) ),
	);

	/** Kaynakta olmayan, bu katmanın eklediği gruplar. */
	const ADDED_SECTORS = array( 'elektrik' );

	/** Elektrik teriminin görseli: Enerji teriminin şu anki (elektrikçi) görseli TAŞINIR; yeni görsel uydurulmaz. */
	const IMAGE_TRANSFER = array( 'from_slug' => 'enerji', 'to_slug' => 'elektrik' );

	/** Sektör alan değişikliği (manifest alanı => yönetilen alan). Değerler belgeden okunur ve manifestle doğrulanır. */
	const SECTOR_FIELD_MAP = array( 'description' => 'description', 'icon' => 'icon_key', 'image' => 'image_attachment_id' );

	/** Satır durumları (kapalı küme). */
	const READY_STATUSES   = array( 'ready', 'ready_local_edits' );
	const BLOCKER_STATUSES = array( 'not_found', 'target_invalid', 'group_differs', 'base_unrecognized', 'slug_taken', 'dependency_unresolved' );

	const STATUS_LABELS = array(
		'ready'                 => 'Uygulanacak (yalnız grup alanı değişir)',
		'ready_local_edits'     => 'Uygulanacak — kayıtta yönetici değişikliği var; o değişiklik korunur ve çakışma olarak işaretli kalır',
		'applied'               => 'Zaten düzeltilmiş (değişiklik yok)',
		'not_found'             => 'Kayıt bulunamadı',
		'target_invalid'        => 'Kayıt durumu güvenle okunamadı (çift/bozuk işaret)',
		'group_differs'         => 'Mevcut grup ne eski ne yeni değer — elle değiştirilmiş',
		'base_unrecognized'     => 'Taban hash tanınmıyor — kayıt bu manifestle içe aktarılmamış',
		'slug_taken'            => 'Elektrik slug\'ı içe aktarma dışı bir terimde kullanılıyor',
		'dependency_unresolved' => 'Grup terimi bulunamadı',
	);

	/** @var MaviBelge_Core_Import_Dry_Run_Service */
	private $dryRun;
	/** @var MaviBelge_Core_Import_Target_Writer */
	private $writer;
	/** @var MaviBelge_Core_Import_Group_Correction_Store */
	private $gcStore;
	/** @var MaviBelge_Core_Import_Transaction */
	private $tx;
	/** @var MaviBelge_Core_Import_Run_Store */
	private $runStore;
	/** @var MaviBelge_Core_Import_Audit_Sink */
	private $audit;
	/** @var callable () => array{ok: bool, manifest: array|null, errors: string[]} */
	private $manifestLoader;
	/** @var callable () => array{ok: bool, document: array|null, digest: string|null, errors: string[]} */
	private $correctionsLoader;
	/** @var callable|null () => void, commit sonrası önbellek geçersizleştirme */
	private $cacheBump;

	public function __construct(
		MaviBelge_Core_Import_Dry_Run_Service $dryRun,
		MaviBelge_Core_Import_Target_Writer $writer,
		MaviBelge_Core_Import_Group_Correction_Store $gcStore,
		MaviBelge_Core_Import_Transaction $tx,
		MaviBelge_Core_Import_Run_Store $runStore,
		MaviBelge_Core_Import_Audit_Sink $audit,
		callable $manifestLoader,
		callable $correctionsLoader,
		callable $cacheBump = null
	) {
		$this->dryRun            = $dryRun;
		$this->writer            = $writer;
		$this->gcStore           = $gcStore;
		$this->tx                = $tx;
		$this->runStore          = $runStore;
		$this->audit             = $audit;
		$this->manifestLoader    = $manifestLoader;
		$this->correctionsLoader = $correctionsLoader;
		$this->cacheBump         = $cacheBump;
	}

	/* ------------------------------------------------------------------ *
	 * SAF yardımcılar (kayıt doğrulayıcı ve depo da kullanır)
	 * ------------------------------------------------------------------ */

	/**
	 * Ücret source_key formülündeki kimlik grubu: yalnız FEE_GROUP_CHANGES'te kayıtlı anahtar + kaydın grubu `to` ise `from`;
	 * aksi hâlde kaydın kendi grubu (eski davranış). Kayıtlı olmayan bir anahtar için hiçbir istisna yoktur.
	 */
	public static function fee_identity_group( $sourceKey, $sectorSlug ) {
		if ( is_string( $sourceKey ) && isset( self::FEE_GROUP_CHANGES[ $sourceKey ] ) && self::FEE_GROUP_CHANGES[ $sourceKey ]['to'] === $sectorSlug ) {
			return self::FEE_GROUP_CHANGES[ $sourceKey ]['from'];
		}
		return $sectorSlug;
	}

	/** Ücret doğal anahtar sorgusunun tarayacağı gruplar (düzeltilen kayıtta eski + yeni). */
	public static function fee_natural_key_groups( $sourceKey, $segmentGroup ) {
		if ( is_string( $sourceKey ) && isset( self::FEE_GROUP_CHANGES[ $sourceKey ] ) && self::FEE_GROUP_CHANGES[ $sourceKey ]['from'] === $segmentGroup ) {
			return array( $segmentGroup, self::FEE_GROUP_CHANGES[ $sourceKey ]['to'] );
		}
		return array( $segmentGroup );
	}

	/** Kullanıcının BİREBİR yazması gereken ifade. */
	public static function confirm_phrase( $mode, $digest ) {
		if ( ! MaviBelge_Core_Import_Apply_Plan::is_digest( $digest ) ) {
			return null;
		}
		if ( 'apply' === $mode ) {
			return 'GRUP DUZELT ' . substr( $digest, 0, 12 );
		}
		if ( 'rollback' === $mode ) {
			return 'GRUP DUZELTME GERI AL ' . substr( $digest, 0, 12 );
		}
		return null;
	}

	/**
	 * SAF — düzeltme belgesinin kapalı doğrulaması: zarf + sabitlerle BİREBİR grup değişiklikleri. Sektör alan değişiklikleri
	 * ve eklenen sektörler belgeden döner (manifestle ayrıca doğrulanır).
	 *
	 * @param mixed $doc
	 * @return array{ok: bool, sector_changes: array, added: array}
	 */
	public static function validate_document( $doc ) {
		$fail = array( 'ok' => false, 'sector_changes' => array(), 'added' => array() );
		$keys = array( 'schema_version', 'record_type', 'correction_version', 'decided_on', 'basis', 'evidence', 'added_sectors', 'sector_field_changes', 'fee_group_changes', 'qualification_group_changes' );
		if ( ! is_array( $doc ) || ! self::has_exact_keys( $doc, $keys ) ) {
			return $fail;
		}
		if ( self::DOCUMENT_SCHEMA !== $doc['schema_version'] || self::DOCUMENT_TYPE !== $doc['record_type'] || self::CORRECTION_VERSION !== $doc['correction_version'] ) {
			return $fail;
		}
		foreach ( array( 'added_sectors', 'sector_field_changes', 'fee_group_changes', 'qualification_group_changes' ) as $k ) {
			if ( ! is_array( $doc[ $k ] ) || array_values( $doc[ $k ] ) !== $doc[ $k ] ) {
				return $fail;
			}
		}
		$fees = array();
		foreach ( $doc['fee_group_changes'] as $c ) {
			if ( ! is_array( $c ) || ! isset( $c['source_key'], $c['from'], $c['to'] ) || isset( $fees[ $c['source_key'] ] ) ) {
				return $fail;
			}
			$fees[ $c['source_key'] ] = array( 'from' => $c['from'], 'to' => $c['to'] );
		}
		if ( self::FEE_GROUP_CHANGES != $fees || count( $fees ) !== count( self::FEE_GROUP_CHANGES ) ) { // phpcs:ignore -- anahtar sırası bağımsız, değerler string.
			return $fail;
		}
		foreach ( $fees as $k => $v ) {
			if ( self::FEE_GROUP_CHANGES[ $k ] !== $v ) {
				return $fail;
			}
		}
		$quals = array();
		foreach ( $doc['qualification_group_changes'] as $c ) {
			if ( ! is_array( $c ) || ! isset( $c['source_key'], $c['from'], $c['to'] ) || isset( $quals[ $c['source_key'] ] ) ) {
				return $fail;
			}
			$quals[ $c['source_key'] ] = array( 'from' => $c['from'], 'to' => $c['to'] );
		}
		if ( count( $quals ) !== count( self::QUALIFICATION_GROUP_CHANGES ) ) {
			return $fail;
		}
		foreach ( self::QUALIFICATION_GROUP_CHANGES as $k => $v ) {
			if ( ! isset( $quals[ $k ] ) || $quals[ $k ] !== $v ) {
				return $fail;
			}
		}
		$added = array();
		foreach ( $doc['added_sectors'] as $s ) {
			if ( ! is_array( $s ) || ! isset( $s['slug'], $s['name'], $s['description'], $s['icon'], $s['image'] ) || ! is_string( $s['slug'] ) ) {
				return $fail;
			}
			$added[ $s['slug'] ] = $s;
		}
		if ( array_keys( $added ) !== self::ADDED_SECTORS ) {
			return $fail;
		}
		$sectorChanges = array();
		foreach ( $doc['sector_field_changes'] as $c ) {
			if ( ! is_array( $c ) || ! self::has_exact_keys( $c, array( 'slug', 'field', 'from', 'to' ) ) || ! is_string( $c['slug'] ) || ! isset( self::SECTOR_FIELD_MAP[ $c['field'] ] )
				|| ! is_string( $c['from'] ) || ! is_string( $c['to'] ) || isset( $sectorChanges[ $c['slug'] ][ $c['field'] ] ) ) {
				return $fail;
			}
			$sectorChanges[ $c['slug'] ][ $c['field'] ] = array( 'from' => $c['from'], 'to' => $c['to'] );
		}
		ksort( $sectorChanges, SORT_STRING );
		return array( 'ok' => true, 'sector_changes' => $sectorChanges, 'added' => $added );
	}

	/* ------------------------------------------------------------------ *
	 * Önizleme
	 * ------------------------------------------------------------------ */

	/**
	 * SALT OKUNUR önizleme. Hiçbir şey yazmaz.
	 *
	 * @return array{ok: bool, error_code: string|null, plan_digest: string|null, rows: array[], summary: array, rollback: array}
	 */
	public function preview() {
		$ctx = $this->context();
		if ( ! $ctx['ok'] ) {
			return self::failed( $ctx['error_code'], $ctx['errors'] );
		}
		$rows = $this->classify_all( $ctx );
		return $this->finish_preview( $ctx, $rows );
	}

	private function finish_preview( array $ctx, array $rows ) {
		$digestRows = array();
		$summary    = array( 'total' => 0, 'by_status' => array(), 'by_type' => array(), 'blocked' => 0, 'ready' => 0, 'applied' => 0 );
		foreach ( $rows as $row ) {
			$digestRows[] = array( $row['type'], $row['source_key'], $row['target_id'], $row['status'], $row['current_hash'], $row['stored_hash'], $row['from'], $row['to'] );
			++$summary['total'];
			$summary['by_status'][ $row['status'] ] = isset( $summary['by_status'][ $row['status'] ] ) ? $summary['by_status'][ $row['status'] ] + 1 : 1;
			$summary['by_type'][ $row['type'] ]     = isset( $summary['by_type'][ $row['type'] ] ) ? $summary['by_type'][ $row['type'] ] + 1 : 1;
			if ( in_array( $row['status'], self::BLOCKER_STATUSES, true ) ) {
				++$summary['blocked'];
			} elseif ( in_array( $row['status'], self::READY_STATUSES, true ) ) {
				++$summary['ready'];
			} else {
				++$summary['applied'];
			}
		}
		ksort( $summary['by_status'] );
		ksort( $summary['by_type'] );
		try {
			$digest = MaviBelge_Core_Import_Hash::hash( array( 'schema' => self::PLAN_SCHEMA, 'version' => self::CORRECTION_VERSION, 'corrections' => $ctx['corrections_digest'], 'rows' => $digestRows ) );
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
			'version'     => self::CORRECTION_VERSION,
		);
	}

	/** Manifest + belge + tutarlılık. */
	private function context() {
		$fail = function ( $code, array $errors = array() ) {
			return array( 'ok' => false, 'error_code' => $code, 'errors' => $errors );
		};
		$loaded = call_user_func( $this->manifestLoader );
		if ( ! is_array( $loaded ) || empty( $loaded['ok'] ) || ! is_array( $loaded['manifest'] ) ) {
			return $fail( 'catalog_manifests_unavailable', is_array( $loaded ) && isset( $loaded['errors'] ) && is_array( $loaded['errors'] ) ? $loaded['errors'] : array() );
		}
		$corr = call_user_func( $this->correctionsLoader );
		if ( ! is_array( $corr ) || empty( $corr['ok'] ) ) {
			return $fail( 'corrections_unavailable', is_array( $corr ) && isset( $corr['errors'] ) && is_array( $corr['errors'] ) ? $corr['errors'] : array() );
		}
		$doc = self::validate_document( $corr['document'] );
		if ( ! $doc['ok'] || ! isset( $corr['digest'] ) || ! MaviBelge_Core_Import_Apply_Plan::is_digest( $corr['digest'] ) ) {
			return $fail( 'corrections_invalid', array( self::FILE_LABEL . ': şeması geçersiz veya eklentideki düzeltme sürümüyle (' . self::CORRECTION_VERSION . ') birebir değil.' ) );
		}
		$m       = $loaded['manifest'];
		$sectors = array();
		$quals   = array();
		$fees    = array();
		foreach ( array( 'sectors', 'qualifications', 'fees' ) as $k ) {
			if ( ! isset( $m[ $k ] ) || ! is_array( $m[ $k ] ) ) {
				return $fail( 'catalog_manifests_unavailable' );
			}
		}
		foreach ( $m['sectors'] as $r ) {
			if ( is_array( $r ) && isset( $r['slug'] ) ) {
				$sectors[ $r['slug'] ] = $r;
			}
		}
		foreach ( $m['qualifications'] as $r ) {
			if ( is_array( $r ) && isset( $r['source_key'] ) ) {
				$quals[ $r['source_key'] ] = $r;
			}
		}
		foreach ( $m['fees'] as $r ) {
			if ( is_array( $r ) && isset( $r['source_key'] ) ) {
				$fees[ $r['source_key'] ] = $r;
			}
		}
		// Manifest düzeltmeyi GERÇEKTEN taşımalı (aksi hâlde eski veri paketi: hiçbir şey yapılmaz).
		foreach ( self::FEE_GROUP_CHANGES as $key => $change ) {
			if ( ! isset( $fees[ $key ] ) || $fees[ $key ]['sector_slug'] !== $change['to'] ) {
				return $fail( 'manifest_not_corrected', array( 'fees.manifest.json: ' . $key . ' düzeltilmiş grubu taşımıyor.' ) );
			}
		}
		foreach ( self::QUALIFICATION_GROUP_CHANGES as $key => $change ) {
			if ( ! isset( $quals[ $key ] ) || ! isset( $quals[ $key ]['sector_slugs'] ) || $quals[ $key ]['sector_slugs'] !== $change['to'] ) {
				return $fail( 'manifest_not_corrected', array( 'qualifications.manifest.json: ' . $key . ' düzeltilmiş grupları taşımıyor.' ) );
			}
		}
		foreach ( $doc['added'] as $slug => $added ) {
			if ( ! isset( $sectors[ $slug ] ) || $sectors[ $slug ]['name'] !== $added['name'] || $sectors[ $slug ]['description'] !== $added['description'] || $sectors[ $slug ]['icon'] !== $added['icon'] || $sectors[ $slug ]['image'] !== $added['image'] ) {
				return $fail( 'manifest_not_corrected', array( 'sectors.manifest.json: ' . $slug . ' düzeltme katmanıyla birebir değil.' ) );
			}
		}
		foreach ( $doc['sector_changes'] as $slug => $fields ) {
			foreach ( $fields as $field => $change ) {
				if ( ! isset( $sectors[ $slug ] ) || $sectors[ $slug ][ $field ] !== $change['to'] ) {
					return $fail( 'manifest_not_corrected', array( 'sectors.manifest.json: ' . $slug . '.' . $field . ' düzeltilmiş değeri taşımıyor.' ) );
				}
			}
		}
		return array(
			'ok'                 => true,
			'error_code'         => null,
			'errors'             => array(),
			'sectors'            => $sectors,
			'qualifications'     => $quals,
			'fees'               => $fees,
			'sector_changes'     => $doc['sector_changes'],
			'added'              => $doc['added'],
			'corrections_digest' => $corr['digest'],
		);
	}

	/** Sabit sıra: eklenen sektörler, değişen sektörler (slug sırası), yeterlilikler, ücretler (sabit tablo sırası). */
	private function classify_all( array $ctx ) {
		$rows = array();
		$transferImage = $this->enerji_image_for_transfer( $ctx );
		foreach ( array_keys( $ctx['added'] ) as $slug ) {
			$rows[] = $this->classify_added_sector( $ctx['sectors'][ $slug ], $transferImage );
		}
		foreach ( $ctx['sector_changes'] as $slug => $changes ) {
			$rows[] = $this->classify_sector( $ctx['sectors'][ $slug ], $changes );
		}
		foreach ( self::QUALIFICATION_GROUP_CHANGES as $key => $change ) {
			$rows[] = $this->classify_qualification( $ctx['qualifications'][ $key ], $change );
		}
		foreach ( self::FEE_GROUP_CHANGES as $key => $change ) {
			$rows[] = $this->classify_fee( $ctx['fees'][ $key ], $change );
		}
		return $rows;
	}

	/** Enerji teriminin ŞU ANKİ görseli (yalnız Enerji kaydı import tabanıyla tanınıyorsa); aksi hâlde 0 (görsel uydurulmaz). */
	private function enerji_image_for_transfer( array $ctx ) {
		$slug = self::IMAGE_TRANSFER['from_slug'];
		if ( ! isset( $ctx['sectors'][ $slug ], $ctx['sector_changes'][ $slug ] ) ) {
			return 0;
		}
		$row = $this->classify_sector( $ctx['sectors'][ $slug ], $ctx['sector_changes'][ $slug ] );
		if ( in_array( $row['status'], self::READY_STATUSES, true ) && isset( $row['detail']['current_image_attachment_id'] ) ) {
			return (int) $row['detail']['current_image_attachment_id'];
		}
		return 0;
	}

	private function classify_added_sector( array $record, $transferImage ) {
		$obs   = $this->dryRun->observe_record( 'sector', $record );
		$entry = $obs['entry'];
		$look  = $obs['lookup'];
		$row   = self::row( 'sector', $record['source_key'], 'create', null, array(), array( 'slug' => $record['slug'], 'name' => $record['name'] ) );
		$fields = MaviBelge_Core_Import_Managed_Fields::project_sector( $record, array( 'image_attachment_id' => $transferImage ) );
		$fields = $fields['fields'];
		$row['detail']['image_attachment_id'] = $transferImage;
		if ( ! $look['target_found'] ) {
			$nk = isset( $entry['natural_key_check'] ) ? $entry['natural_key_check'] : null;
			if ( 'none' !== $nk ) {
				$row['status'] = 'slug_taken';
				return $row;
			}
			$row['status']       = 'ready';
			$row['new_fields']   = $fields;
			return $row;
		}
		if ( ! empty( $look['duplicate_targets'] ) || empty( $look['target_state_valid'] ) || ! is_array( $look['current_managed_fields'] ) ) {
			$row['status'] = 'target_invalid';
			return $row;
		}
		$row['target_id']    = $look['target_id'];
		$current             = $look['current_managed_fields'];
		$row['current_hash'] = self::safe_hash( $current );
		$row['stored_hash']  = $look['last_applied_hash'];
		// Önceden oluşturulmuş: ad/slug/açıklama/ikon manifestle aynı ve taban = mevcut içerik ise uygulanmış sayılır.
		$expected = $fields;
		$expected['image_attachment_id'] = $current['image_attachment_id'];
		$row['status'] = ( self::others_equal( $current, $expected, array() ) && $row['stored_hash'] === self::safe_hash( $current ) ) ? 'applied' : 'group_differs';
		return $row;
	}

	private function classify_sector( array $record, array $changes ) {
		$obs  = $this->dryRun->observe_record( 'sector', $record );
		$look = $obs['lookup'];
		$from = array();
		$to   = array();
		foreach ( $changes as $field => $c ) {
			$from[ $field ] = $c['from'];
			$to[ $field ]   = $c['to'];
		}
		ksort( $from );
		ksort( $to );
		$row = self::row( 'sector', $record['source_key'], 'update', null, $from, $to );
		if ( ! $look['target_found'] ) {
			$row['status'] = 'not_found';
			return $row;
		}
		if ( ! empty( $look['duplicate_targets'] ) || empty( $look['target_state_valid'] ) || ! is_array( $look['current_managed_fields'] ) ) {
			$row['status'] = 'target_invalid';
			return $row;
		}
		$current                                     = $look['current_managed_fields'];
		$row['target_id']                            = $look['target_id'];
		$row['current_hash']                         = self::safe_hash( $current );
		$row['stored_hash']                          = $look['last_applied_hash'];
		$row['detail']['current_image_attachment_id'] = $current['image_attachment_id'];
		// Taban: manifest kaydının ESKİ değerli izdüşümü. Görsel: değişmeyen sektörde mevcut ek kimliği; Enerji'de eski görsel
		// mevcut ek kimliğidir (yönetici görseli değiştirdiyse taban tanınmaz -> engel).
		$oldRecord = $record;
		$newImage  = $current['image_attachment_id'];
		foreach ( $changes as $field => $c ) {
			$oldRecord[ $field ] = $c['from'];
			if ( 'image' === $field ) {
				$newImage = '' === $c['to'] ? 0 : null;
			}
		}
		if ( null === $newImage ) {
			// Bu araç sektöre YENİ bir görsel atamaz (yalnız görsel kaldırma veya taşıma).
			$row['status'] = 'dependency_unresolved';
			return $row;
		}
		$oldFields = MaviBelge_Core_Import_Managed_Fields::project_sector( $oldRecord, array( 'image_attachment_id' => $current['image_attachment_id'] ) );
		$newFields = MaviBelge_Core_Import_Managed_Fields::project_sector( $record, array( 'image_attachment_id' => $newImage ) );
		return self::decide( $row, $current, $look['last_applied_hash'], $oldFields['fields'], $newFields['fields'], self::sector_managed_fields( $changes ), null );
	}

	private function classify_qualification( array $record, array $change ) {
		$obs  = $this->dryRun->observe_record( 'qualification', $record );
		$look = $obs['lookup'];
		$row  = self::row( 'qualification', $record['source_key'], 'update', null, $change['from'], $change['to'] );
		$row['detail']['name'] = $record['name'];
		$row['detail']['code'] = $record['code'];
		if ( ! $look['target_found'] ) {
			$row['status'] = 'not_found';
			return $row;
		}
		if ( ! empty( $look['duplicate_targets'] ) || empty( $look['target_state_valid'] ) || ! is_array( $look['current_managed_fields'] ) ) {
			$row['status'] = 'target_invalid';
			return $row;
		}
		$current             = $look['current_managed_fields'];
		$row['target_id']    = $look['target_id'];
		$row['current_hash'] = self::safe_hash( $current );
		$row['stored_hash']  = $look['last_applied_hash'];
		$deps                = isset( $obs['dependencies']['sector_term_ids'] ) && is_array( $obs['dependencies']['sector_term_ids'] ) ? $obs['dependencies']['sector_term_ids'] : array();
		// Eski grupların terimleri: aynı kaydın ESKİ gruplu hâli gözlenerek çözülür (bağımlılık haritası yalnız kaydın gruplarını taşır).
		$oldRecord                 = $record;
		$oldRecord['sector_slugs'] = $change['from'];
		$oldObs                    = $this->dryRun->observe_record( 'qualification', $oldRecord );
		$oldDeps                   = isset( $oldObs['dependencies']['sector_term_ids'] ) && is_array( $oldObs['dependencies']['sector_term_ids'] ) ? $oldObs['dependencies']['sector_term_ids'] : array();
		$fromIds                   = self::term_ids( $oldDeps, $change['from'] );
		if ( null === $fromIds ) {
			$row['status'] = 'dependency_unresolved';
			return $row;
		}
		$oldFields = MaviBelge_Core_Import_Managed_Fields::project_qualification( $record, array( 'sector_term_ids' => $fromIds ) );
		$toIds     = self::term_ids( $deps, $change['to'] );
		if ( null === $toIds ) {
			// Hedef grup (yalnız eklenen Elektrik olabilir) henüz yok: uygulamada önce oluşturulur. Yalnız ESKİ hâl doğrulanır.
			if ( array() !== array_diff( $change['to'], array_merge( self::ADDED_SECTORS, array_keys( $deps ) ) ) ) {
				$row['status'] = 'dependency_unresolved';
				return $row;
			}
			$row['detail']['pending_sector_creation'] = true;
			$row['detail']['changed_fields']          = array( 'sector_term_ids' );
			return self::decide( $row, $current, $look['last_applied_hash'], $oldFields['fields'], null, array( 'sector_term_ids' ), null );
		}
		$newFields = MaviBelge_Core_Import_Managed_Fields::project_qualification( $record, array( 'sector_term_ids' => $toIds ) );
		return self::decide( $row, $current, $look['last_applied_hash'], $oldFields['fields'], $newFields['fields'], array( 'sector_term_ids' ), 'qualification' );
	}

	private function classify_fee( array $record, array $change ) {
		$obs  = $this->dryRun->observe_record( 'fee', $record );
		$look = $obs['lookup'];
		$row  = self::row( 'fee', $record['source_key'], 'update', null, $change['from'], $change['to'] );
		$row['detail']['name']  = $record['profession_name'];
		$row['detail']['level'] = $record['level'];
		$row['detail']['code']  = $record['qualification_code'];
		if ( ! $look['target_found'] ) {
			$row['status'] = 'not_found';
			return $row;
		}
		if ( ! empty( $look['duplicate_targets'] ) || empty( $look['target_state_valid'] ) || ! is_array( $look['current_managed_fields'] ) ) {
			$row['status'] = 'target_invalid';
			return $row;
		}
		$current             = $look['current_managed_fields'];
		$row['target_id']    = $look['target_id'];
		$row['current_hash'] = self::safe_hash( $current );
		$row['stored_hash']  = $look['last_applied_hash'];
		$oldRecord           = $record;
		$oldRecord['sector_slug'] = $change['from'];
		$old = MaviBelge_Core_Import_Dry_Run_Planner::project_for_apply( 'fee', $oldRecord, $obs['dependencies'] );
		$new = MaviBelge_Core_Import_Dry_Run_Planner::project_for_apply( 'fee', $record, $obs['dependencies'] );
		if ( ! $old['ok'] || ! $new['ok'] ) {
			$row['status'] = 'dependency_unresolved';
			return $row;
		}
		$row = self::decide( $row, $current, $look['last_applied_hash'], $old['fields'], $new['fields'], array( 'sector_slug' ), 'fee' );
		if ( in_array( $row['status'], self::READY_STATUSES, true ) ) {
			$marker = $this->gcStore->read_fee_marker( $row['target_id'] );
			$row['detail']['marker_rebind'] = is_string( $marker ) && self::marker_rebinds( $row['source_key'], $marker, array( $row['old_hash'], $row['stored_hash'] ) );
		}
		return $row;
	}

	/**
	 * Faz 15 yayıncı işareti, etkinleştirme anındaki içerik özetine bağlıdır (marker(sk, hash)). Grup düzeltmesi özeti değiştirdiği
	 * için, işaret bilinen eski özetlerden birine bağlıysa yeni özete yeniden bağlanır; aksi hâlde (yönetici elle yayınladıysa) DOKUNULMAZ.
	 *
	 * @param string   $sourceKey
	 * @param string   $marker
	 * @param array    $candidates Eski özet adayları (yeni biçim eski izdüşüm, saklı taban).
	 */
	private static function marker_rebinds( $sourceKey, $marker, array $candidates ) {
		if ( '' === $marker ) {
			return false;
		}
		foreach ( $candidates as $candidate ) {
			if ( is_string( $candidate ) && MaviBelge_Core_Import_Apply_Plan::is_digest( $candidate ) && hash_equals( MaviBelge_Core_Import_Fee_Publisher::marker( $sourceKey, $candidate ), $marker ) ) {
				return true;
			}
		}
		return false;
	}

	/**
	 * SAF karar: izinli alanlar eski/yeni değerde mi, saklı taban hash'i eski izdüşümü (veya eski biçimli hash'i) mi.
	 *
	 * @param array      $row
	 * @param array      $current   Mevcut yönetilen alanlar.
	 * @param mixed      $stored    Etkin saklı taban hash'i.
	 * @param array      $oldFields Yeni manifest kaydının ESKİ grup değerli izdüşümü (beklenen taban).
	 * @param array|null $newFields Yazılacak taban (null: hedef terim henüz yok, yalnız eski hâl doğrulanır).
	 * @param string[]   $allowed   Değişmesine izin verilen yönetilen alanlar.
	 * @param string|null $legacyType 'fee'|'qualification' eski biçimli hash tanıma için.
	 */
	private static function decide( array $row, array $current, $stored, array $oldFields, $newFields, array $allowed, $legacyType ) {
		$oldHash = self::safe_hash( $oldFields );
		$oldForms = array( $oldHash );
		if ( 'fee' === $legacyType ) {
			$oldForms[] = self::safe_hash( MaviBelge_Core_Import_Managed_Fields::legacy_fee_hash_input( $oldFields ) );
		} elseif ( 'qualification' === $legacyType || null === $legacyType ) {
			if ( isset( $oldFields['sector_term_ids'] ) ) {
				$legacy = MaviBelge_Core_Import_Managed_Fields::legacy_qualification_hash_input( $oldFields );
				if ( null !== $legacy ) {
					$oldForms[] = self::safe_hash( $legacy );
				}
			}
		}
		$row['old_hash'] = $oldHash;
		$curAllowed      = self::pick( $current, $allowed );
		$oldAllowed      = self::pick( $oldFields, $allowed );
		$baseIsOld  = is_string( $stored ) && in_array( $stored, $oldForms, true );
		if ( null !== $newFields ) {
			$newHash    = self::safe_hash( $newFields );
			$newAllowed = self::pick( $newFields, $allowed );
			$row['new_hash']   = $newHash;
			$row['new_fields'] = $newFields;
			$changed           = array();
			foreach ( $allowed as $field ) {
				if ( ! array_key_exists( $field, $current ) || $current[ $field ] !== $newFields[ $field ] ) {
					$changed[] = $field;
				}
			}
			$row['detail']['changed_fields'] = $changed;
			if ( $curAllowed === $newAllowed && $stored === $newHash ) {
				$row['status'] = 'applied';
				return $row;
			}
			if ( $curAllowed === $newAllowed && $baseIsOld ) {
				// Grup elle zaten yeni değere getirilmiş; yalnız taban hash'i güncellenir.
				$row['status'] = self::others_equal( $current, $oldFields, $allowed ) ? 'ready' : 'ready_local_edits';
				return $row;
			}
		}
		if ( $curAllowed !== $oldAllowed ) {
			$row['status'] = 'group_differs';
			return $row;
		}
		if ( ! $baseIsOld ) {
			$row['status'] = 'base_unrecognized';
			return $row;
		}
		$row['status'] = self::others_equal( $current, $oldFields, $allowed ) ? 'ready' : 'ready_local_edits';
		return $row;
	}

	/* ------------------------------------------------------------------ *
	 * Uygula
	 * ------------------------------------------------------------------ */

	/** @return array{ok: bool, status: string, error_code: string|null, processed: int, plan_digest: string|null} */
	public function apply_correction( $confirmDigest ) {
		return $this->guarded( $confirmDigest, 'apply' );
	}

	/** @return array{ok: bool, status: string, error_code: string|null, processed: int, plan_digest: string|null} */
	public function rollback_correction( $confirmDigest ) {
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
		if ( null !== $this->gcStore->get_state() ) {
			// Önceki uygulamanın geri alma kaydı duruyor (kısmen değiştirilmiş veri): üstüne yazılmaz.
			return self::result( false, 'rejected', 'previous_state_exists', 0, $confirmDigest );
		}
		if ( true !== $this->tx->begin() ) {
			return self::result( false, 'failed', 'transaction_begin_failed', 0, $confirmDigest );
		}
		$items   = array();
		$audit   = array();
		$created = null;
		$error   = null;
		foreach ( array( 'sector', 'qualification', 'fee' ) as $phase ) {
			foreach ( $pv['rows'] as $row ) {
				if ( $phase !== $row['type'] || ! in_array( $row['status'], self::READY_STATUSES, true ) ) {
					continue;
				}
				$res = $this->apply_row( $ctx, $row );
				if ( ! $res['ok'] ) {
					$error = $res['error'];
					break 2;
				}
				if ( 'create' === $row['action'] ) {
					$created = $res['item']['id'];
				}
				$items[] = $res['item'];
				$audit[] = $res['audit'];
			}
		}
		if ( null === $error ) {
			$state = array( 'schema' => self::STATE_SCHEMA, 'version' => self::CORRECTION_VERSION, 'plan_digest' => $confirmDigest, 'created_term_id' => $created, 'items' => $items );
			if ( true !== $this->gcStore->put_state( $state ) ) {
				$error = 'state_write_failed';
			}
		}
		if ( null === $error ) {
			foreach ( array_chunk( $audit, MaviBelge_Core_Import_Apply_Plan::MAX_BATCH_SIZE ) as $i => $chunk ) {
				if ( true !== $this->audit->record( MaviBelge_Core_Audit_Log::EVENT_IMPORT_GROUP_CORRECTION_APPLIED, 0, array( 'batch_no' => $i, 'items' => $chunk ) ) ) {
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
		$this->bump_cache();
		return self::result( true, 'completed', null, count( $items ), $confirmDigest );
	}

	/** Tek satır: TOCTOU yeniden gözlem -> dar yazma -> katı readback. */
	private function apply_row( array $ctx, array $row ) {
		$fail = function ( $code ) {
			return array( 'ok' => false, 'error' => $code );
		};
		if ( 'sector' === $row['type'] && 'create' === $row['action'] ) {
			$record = $ctx['sectors'][ self::slug_of( $row['source_key'] ) ];
			$fields = $row['new_fields'];
			$hash   = self::safe_hash( $fields );
			$prep   = MaviBelge_Core_Import_Write_Payload::prepare( 'sector', $fields, $record['source_key'], $hash );
			if ( ! $prep['ok'] ) {
				return $fail( 'payload_invalid' );
			}
			$obs = $this->dryRun->observe_record( 'sector', $record );
			if ( $obs['lookup']['target_found'] || 'none' !== $obs['entry']['natural_key_check'] ) {
				return $fail( 'toctou_drift' );
			}
			$res = $this->writer->create_sector( $prep['payload'] );
			if ( ! is_array( $res ) || true !== $res['ok'] || ! is_int( $res['id'] ) ) {
				return $fail( 'write_failed' );
			}
			$after = $this->dryRun->observe_record( 'sector', $record );
			if ( ! $after['lookup']['target_found'] || $after['lookup']['target_id'] !== $res['id'] || ! is_array( $after['lookup']['current_managed_fields'] ) || ! self::others_equal( $after['lookup']['current_managed_fields'], $fields, array() ) || $after['lookup']['last_applied_hash'] !== $hash ) {
				return $fail( 'readback_mismatch' );
			}
			return array(
				'ok'    => true,
				'item'  => array( 'type' => 'sector', 'source_key' => $record['source_key'], 'id' => $res['id'], 'action' => 'create', 'before' => null, 'after' => array( 'fields' => $fields, 'hash' => $hash ) ),
				'audit' => array( 'source_key' => $record['source_key'], 'type' => 'sector', 'decision' => 'create', 'target_id' => $res['id'], 'old_hash' => null, 'new_hash' => $hash, 'changed_fields' => array_keys( $fields ) ),
			);
		}
		$record = 'sector' === $row['type'] ? $ctx['sectors'][ self::slug_of( $row['source_key'] ) ] : ( 'qualification' === $row['type'] ? $ctx['qualifications'][ $row['source_key'] ] : $ctx['fees'][ $row['source_key'] ] );
		// TOCTOU: aynı sınıflandırma (yeterlilikte yeni Elektrik terimi artık çözülür).
		if ( 'sector' === $row['type'] ) {
			$again = $this->classify_sector( $record, $ctx['sector_changes'][ self::slug_of( $row['source_key'] ) ] );
		} elseif ( 'qualification' === $row['type'] ) {
			$again = $this->classify_qualification( $record, self::QUALIFICATION_GROUP_CHANGES[ $row['source_key'] ] );
		} else {
			$again = $this->classify_fee( $record, self::FEE_GROUP_CHANGES[ $row['source_key'] ] );
		}
		if ( $again['target_id'] !== $row['target_id'] || $again['status'] !== $row['status'] || $again['current_hash'] !== $row['current_hash'] || $again['stored_hash'] !== $row['stored_hash'] || ! isset( $again['new_fields'] ) || ! is_array( $again['new_fields'] ) ) {
			return $fail( 'toctou_drift' );
		}
		$id      = $row['target_id'];
		$newHash = $again['new_hash'];
		$rawHash = $this->gcStore->read_raw_hash( $row['type'], $id );
		if ( null === $rawHash ) {
			return $fail( 'state_unreadable' );
		}
		$allowed      = self::allowed_for( $row );
		$beforeAll    = $this->current_fields( $row['type'], $record );
		if ( null === $beforeAll ) {
			return $fail( 'state_unreadable' );
		}
		$beforeFields = self::pick( $beforeAll, $allowed );
		$afterFields  = self::pick( $again['new_fields'], $allowed );
		$beforeMarker = null;
		$afterMarker  = null;
		if ( 'fee' === $row['type'] ) {
			$beforeMarker = $this->gcStore->read_fee_marker( $id );
			if ( null === $beforeMarker ) {
				return $fail( 'state_unreadable' );
			}
			// Araçla etkinleştirilmiş ücretin yayın işareti eski içerik özetine bağlıydı: yeni özete yeniden bağlanır.
			$rebind = self::marker_rebinds( $row['source_key'], $beforeMarker, array( $again['old_hash'], $row['stored_hash'] ) );
			$afterMarker = $rebind ? MaviBelge_Core_Import_Fee_Publisher::marker( $row['source_key'], $newHash ) : null;
			$ok = $this->gcStore->update_fee_group( $id, $afterFields['sector_slug'], $newHash, $afterMarker );
		} elseif ( 'qualification' === $row['type'] ) {
			$ok = $this->gcStore->update_qualification_groups( $id, $afterFields['sector_term_ids'], $newHash );
		} else {
			$ok = $this->gcStore->update_sector_fields( $id, $afterFields, $newHash );
		}
		if ( true !== $ok ) {
			return $fail( 'write_failed' );
		}
		// Katı readback: izinli alanlar yeni değerde, diğer alanlar DOKUNULMAMIŞ, taban yeni.
		$cur = $this->current_fields( $row['type'], $record );
		if ( null === $cur || self::pick( $cur, $allowed ) !== $afterFields || ! self::others_equal( $cur, $beforeAll, $allowed ) || $this->gcStore->read_raw_hash( $row['type'], $id ) !== $newHash ) {
			return $fail( 'readback_mismatch' );
		}
		$check = 'sector' === $row['type'] ? $this->classify_sector( $record, $ctx['sector_changes'][ self::slug_of( $row['source_key'] ) ] ) : ( 'qualification' === $row['type'] ? $this->classify_qualification( $record, self::QUALIFICATION_GROUP_CHANGES[ $row['source_key'] ] ) : $this->classify_fee( $record, self::FEE_GROUP_CHANGES[ $row['source_key'] ] ) );
		if ( 'applied' !== $check['status'] ) {
			return $fail( 'readback_mismatch' );
		}
		if ( 'fee' === $row['type'] ) {
			$markerNow = $this->gcStore->read_fee_marker( $id );
			if ( $markerNow !== ( null === $afterMarker ? $beforeMarker : $afterMarker ) ) {
				return $fail( 'readback_mismatch' );
			}
		}
		return array(
			'ok'    => true,
			'item'  => array(
				'type'       => $row['type'],
				'source_key' => $row['source_key'],
				'id'         => $id,
				'action'     => 'update',
				'before'     => array( 'fields' => $beforeFields, 'hash' => $rawHash, 'marker' => $beforeMarker ),
				'after'      => array( 'fields' => $afterFields, 'hash' => $newHash, 'marker' => null === $afterMarker ? $beforeMarker : $afterMarker ),
			),
			'audit' => array( 'source_key' => $row['source_key'], 'type' => $row['type'], 'decision' => 'update', 'target_id' => $id, 'old_hash' => MaviBelge_Core_Import_Apply_Plan::is_digest( $rawHash ) ? $rawHash : null, 'new_hash' => $newHash, 'changed_fields' => array_keys( $afterFields ) ),
		);
	}

	/** Kaydın GÜNCEL yönetilen alanları (yoksa null). */
	private function current_fields( $type, array $record ) {
		$obs = $this->dryRun->observe_record( $type, $record );
		return $obs['lookup']['target_found'] && is_array( $obs['lookup']['current_managed_fields'] ) ? $obs['lookup']['current_managed_fields'] : null;
	}

	/* ------------------------------------------------------------------ *
	 * Geri al
	 * ------------------------------------------------------------------ */

	/** SALT OKUNUR geri alma görünümü (önizlemeye eklenir). */
	private function rollback_view() {
		$state = $this->gcStore->get_state();
		if ( ! self::valid_state( $state ) ) {
			return array( 'available' => false, 'rollback_digest' => null, 'rows' => array(), 'blocked' => 0 );
		}
		$rows    = array();
		$blocked = 0;
		foreach ( $state['items'] as $item ) {
			$status = $this->rollback_status( $state, $item );
			if ( 'restorable' !== $status ) {
				++$blocked;
			}
			$rows[] = array( 'type' => $item['type'], 'source_key' => $item['source_key'], 'target_id' => $item['id'], 'action' => $item['action'], 'status' => $status );
		}
		try {
			$digest = MaviBelge_Core_Import_Hash::hash( array( 'schema' => self::ROLLBACK_SCHEMA, 'applied' => $state['plan_digest'], 'rows' => $rows ) );
		} catch ( InvalidArgumentException $e ) {
			return array( 'available' => false, 'rollback_digest' => null, 'rows' => array(), 'blocked' => 0 );
		}
		return array( 'available' => true, 'rollback_digest' => $digest, 'rows' => $rows, 'blocked' => $blocked, 'applied_digest' => $state['plan_digest'] );
	}

	/** restorable | changed_since_apply | not_found | term_in_use */
	private function rollback_status( array $state, array $item ) {
		$type = $item['type'];
		if ( 'create' === $item['action'] ) {
			$obs = $this->dryRun->observe_record( 'sector', $this->state_sector_record( $item ) );
			$look = $obs['lookup'];
			if ( ! $look['target_found'] || $look['target_id'] !== $item['id'] ) {
				return 'not_found';
			}
			if ( ! is_array( $look['current_managed_fields'] ) || ! self::others_equal( $look['current_managed_fields'], $item['after']['fields'], array() ) || $this->gcStore->read_raw_hash( 'sector', $item['id'] ) !== $item['after']['hash'] ) {
				return 'changed_since_apply';
			}
			return 'restorable';
		}
		$record = $this->record_for_item( $item );
		if ( null === $record ) {
			return 'not_found';
		}
		$obs  = $this->dryRun->observe_record( $type, $record );
		$look = $obs['lookup'];
		if ( ! $look['target_found'] || $look['target_id'] !== $item['id'] || ! is_array( $look['current_managed_fields'] ) ) {
			return 'not_found';
		}
		$allowed = array_keys( $item['after']['fields'] );
		if ( self::pick( $look['current_managed_fields'], $allowed ) !== $item['after']['fields'] || $this->gcStore->read_raw_hash( $type, $item['id'] ) !== $item['after']['hash'] ) {
			return 'changed_since_apply';
		}
		if ( 'fee' === $type && $this->gcStore->read_fee_marker( $item['id'] ) !== $item['after']['marker'] ) {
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
		$state = $this->gcStore->get_state();
		if ( true !== $this->tx->begin() ) {
			return self::result( false, 'failed', 'transaction_begin_failed', 0, $confirmDigest );
		}
		$error = null;
		$audit = array();
		$done  = 0;
		// Ters sıra: ücretler, yeterlilikler, sektörler; en son oluşturulan terim (artık boş) kaldırılır.
		foreach ( array_reverse( $state['items'] ) as $item ) {
			if ( 'create' === $item['action'] ) {
				if ( true !== $this->gcStore->delete_created_sector_term( $item['id'], $item['source_key'] ) ) {
					$error = 'term_in_use';
					break;
				}
				$audit[] = array( 'source_key' => $item['source_key'], 'type' => 'sector', 'decision' => 'create', 'target_id' => $item['id'], 'old_hash' => $item['after']['hash'], 'new_hash' => null, 'changed_fields' => array_keys( $item['after']['fields'] ) );
				++$done;
				continue;
			}
			$b = $item['before'];
			if ( 'fee' === $item['type'] ) {
				$ok = $this->gcStore->update_fee_group( $item['id'], $b['fields']['sector_slug'], $b['hash'], $b['marker'] !== $item['after']['marker'] ? $b['marker'] : null );
			} elseif ( 'qualification' === $item['type'] ) {
				$ok = $this->gcStore->update_qualification_groups( $item['id'], $b['fields']['sector_term_ids'], $b['hash'] );
			} else {
				$ok = $this->gcStore->update_sector_fields( $item['id'], $b['fields'], $b['hash'] );
			}
			if ( true !== $ok ) {
				$error = 'write_failed';
				break;
			}
			$record = $this->record_for_item( $item );
			$cur    = null === $record ? null : $this->dryRun->observe_record( $item['type'], $record );
			if ( null === $cur || ! is_array( $cur['lookup']['current_managed_fields'] ) || self::pick( $cur['lookup']['current_managed_fields'], array_keys( $b['fields'] ) ) !== $b['fields'] || $this->gcStore->read_raw_hash( $item['type'], $item['id'] ) !== $b['hash'] ) {
				$error = 'readback_mismatch';
				break;
			}
			$audit[] = array( 'source_key' => $item['source_key'], 'type' => $item['type'], 'decision' => 'update', 'target_id' => $item['id'], 'old_hash' => $item['after']['hash'], 'new_hash' => MaviBelge_Core_Import_Apply_Plan::is_digest( $b['hash'] ) ? $b['hash'] : null, 'changed_fields' => array_keys( $b['fields'] ) );
			++$done;
		}
		if ( null === $error && true !== $this->gcStore->put_state( null ) ) {
			$error = 'state_write_failed';
		}
		if ( null === $error ) {
			foreach ( array_chunk( $audit, MaviBelge_Core_Import_Apply_Plan::MAX_BATCH_SIZE ) as $i => $chunk ) {
				if ( true !== $this->audit->record( MaviBelge_Core_Audit_Log::EVENT_IMPORT_GROUP_CORRECTION_ROLLED_BACK, 0, array( 'batch_no' => $i, 'items' => $chunk ) ) ) {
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
		$this->bump_cache();
		return self::result( true, 'completed', null, $done, $confirmDigest );
	}

	/** Durum kaydındaki öğenin GÜNCEL manifest kaydı (geri almada gözlem için). */
	private function record_for_item( array $item ) {
		$loaded = call_user_func( $this->manifestLoader );
		if ( ! is_array( $loaded ) || empty( $loaded['ok'] ) ) {
			return null;
		}
		$list = 'sector' === $item['type'] ? 'sectors' : ( 'qualification' === $item['type'] ? 'qualifications' : 'fees' );
		foreach ( $loaded['manifest'][ $list ] as $r ) {
			if ( is_array( $r ) && isset( $r['source_key'] ) && $r['source_key'] === $item['source_key'] ) {
				return $r;
			}
		}
		return null;
	}

	private function state_sector_record( array $item ) {
		$r = $this->record_for_item( $item );
		return null === $r ? array( 'source_key' => $item['source_key'] ) : $r;
	}

	private static function valid_state( $state ) {
		return is_array( $state ) && isset( $state['schema'], $state['version'], $state['plan_digest'], $state['items'] ) && self::STATE_SCHEMA === $state['schema']
			&& self::CORRECTION_VERSION === $state['version'] && is_array( $state['items'] ) && array() !== $state['items'];
	}

	/* ------------------------------------------------------------------ *
	 * Küçük yardımcılar
	 * ------------------------------------------------------------------ */

	private function bump_cache() {
		if ( null !== $this->cacheBump ) {
			call_user_func( $this->cacheBump );
		}
	}

	private static function allowed_for( array $row ) {
		if ( 'fee' === $row['type'] ) {
			return array( 'sector_slug' );
		}
		if ( 'qualification' === $row['type'] ) {
			return array( 'sector_term_ids' );
		}
		$out = array();
		foreach ( array_keys( $row['to'] ) as $field ) {
			$out[] = self::SECTOR_FIELD_MAP[ $field ];
		}
		sort( $out, SORT_STRING );
		return $out;
	}

	private static function sector_managed_fields( array $changes ) {
		$out = array();
		foreach ( array_keys( $changes ) as $field ) {
			$out[] = self::SECTOR_FIELD_MAP[ $field ];
		}
		sort( $out, SORT_STRING );
		return $out;
	}

	private static function slug_of( $sectorSourceKey ) {
		return substr( $sectorSourceKey, strlen( 'sector:' ) );
	}

	/** @return int[]|null slug listesi -> terim ID'leri (kanonik); biri bile çözülmezse null. */
	private static function term_ids( array $deps, array $slugs ) {
		$ids = array();
		foreach ( $slugs as $slug ) {
			$id = MaviBelge_Core_Import_Record_Validator::resolve_verified_dependency( array( 'sector_term_ids' => $deps ), 'sector_term_ids', $slug );
			if ( null === $id ) {
				return null;
			}
			$ids[] = $id;
		}
		return MaviBelge_Core_Import_Managed_Fields::canonical_term_ids( $ids );
	}

	private static function pick( array $fields, array $keys ) {
		$out = array();
		foreach ( $keys as $k ) {
			$out[ $k ] = array_key_exists( $k, $fields ) ? $fields[ $k ] : null;
		}
		return $out;
	}

	private static function others_equal( array $a, array $b, array $except ) {
		foreach ( $except as $k ) {
			unset( $a[ $k ], $b[ $k ] );
		}
		ksort( $a );
		ksort( $b );
		return $a === $b;
	}

	private static function safe_hash( $fields ) {
		try {
			return MaviBelge_Core_Import_Hash::hash( $fields );
		} catch ( InvalidArgumentException $e ) {
			return null;
		}
	}

	private static function row( $type, $sourceKey, $action, $targetId, $from, $to ) {
		return array(
			'type'         => $type,
			'source_key'   => $sourceKey,
			'action'       => $action,
			'target_id'    => $targetId,
			'status'       => 'not_found',
			'from'         => $from,
			'to'           => $to,
			'current_hash' => null,
			'stored_hash'  => null,
			'old_hash'     => null,
			'new_hash'     => null,
			'detail'       => array(),
		);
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
		return array( 'ok' => false, 'error_code' => $code, 'load_errors' => $safe, 'plan_digest' => null, 'rows' => array(), 'summary' => array( 'total' => 0, 'by_status' => array(), 'by_type' => array(), 'blocked' => 0, 'ready' => 0, 'applied' => 0 ), 'rollback' => array( 'available' => false, 'rollback_digest' => null, 'rows' => array(), 'blocked' => 0 ), 'version' => self::CORRECTION_VERSION );
	}

	private static function result( $ok, $status, $errorCode, $processed, $digest ) {
		return array( 'ok' => $ok, 'status' => $status, 'error_code' => $errorCode, 'processed' => $processed, 'plan_digest' => $digest );
	}
}
