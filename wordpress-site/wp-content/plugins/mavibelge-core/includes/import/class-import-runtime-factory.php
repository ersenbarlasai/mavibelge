<?php
/**
 * Faz 6B4 — CLI ve admin için TEK ortak import çalışma-zamanı grafiği.
 *
 * WP-CLI komutu ve admin ekranı repository/writer/transaction/run store/audit bağımlılıklarını AYRI AYRI
 * kurmaz; ikisi de bu factory'den aynı, tembel ve önbellekli servis örneklerini alır. Böylece aynı fixture
 * için CLI ve admin AYNI summary/entries/manifest digest/plan digest'ini üretir; ikinci bir importer veya
 * karar motoru yoktur (kararlar `Dry_Run_Service`/`Dry_Run_Planner`/`Apply_Eligibility`/`Write_Payload`).
 *
 * Sektör görsel eşlemesi burada DOĞRULANIR: option okunur, güncel sektör manifestiyle
 * `MaviBelge_Core_Import_Sector_Image_Map::validate_envelope()`'tan geçirilir ve YALNIZ geçerliyse repository'ye
 * verilir. Geçersiz/eski map repository'ye hiçbir zaman ulaşmaz (görselli sektörler `blocked_dependency` kalır).
 *
 * Kurucu `$overrides` (YALNIZ testler ve izole runtime içindir; WP-CLI/admin bunu geçmez, istemciden hiçbir değer
 * taşınmaz): manifest_dir, image_map_raw, attachment_inspector, repository_factory (callable(array $map)),
 * writer, tx, store, audit, fee_visibility_blocker (callable(int)), fee_decisions_loader (callable()), fee_inventory (callable()|null).
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class MaviBelge_Core_Import_Runtime_Factory {

	/** @var array */
	private $overrides;
	/** @var array<string,mixed> */
	private $memo = array();

	/** @param array $overrides Bkz. sınıf docblock'u; varsayılan boş (gerçek WordPress bağımlılıkları). */
	public function __construct( array $overrides = array() ) {
		$this->overrides = $overrides;
	}

	/** @return string|null Yalnız testlerde verilen manifest dizini. */
	public function manifest_dir() {
		return isset( $this->overrides['manifest_dir'] ) && is_string( $this->overrides['manifest_dir'] ) && '' !== $this->overrides['manifest_dir'] ? $this->overrides['manifest_dir'] : null;
	}

	/**
	 * Sektör görsel eşlemesinin ŞU ANKİ doğrulanmış durumu (SALT OKUNUR).
	 *
	 * @return array{present: bool, valid: bool, errors: string[], mappings: array<string,int>, digest: string|null,
	 *   manifest_digest: string|null, required: array<string,string>}
	 */
	public function image_map_state() {
		return $this->memoize(
			'image_map_state',
			function () {
				$loaded  = MaviBelge_Core_Import_Manifest_Loader::load_all( $this->manifest_dir() );
				$records = $loaded['ok'] && isset( $loaded['manifest']['sectors'] ) && is_array( $loaded['manifest']['sectors'] ) ? $loaded['manifest']['sectors'] : array();
				if ( ! $loaded['ok'] ) {
					return array( 'present' => false, 'valid' => false, 'errors' => array( 'manifest_unavailable' ), 'mappings' => array(), 'digest' => null, 'manifest_digest' => null, 'required' => array() );
				}
				$manifestDigest = MaviBelge_Core_Import_Sector_Image_Map::manifest_digest_for( $records );
				$raw            = array_key_exists( 'image_map_raw', $this->overrides ) ? $this->overrides['image_map_raw'] : get_option( MaviBelge_Core_Import_Sector_Image_Map::OPTION, null );
				$inspect        = isset( $this->overrides['attachment_inspector'] ) ? $this->overrides['attachment_inspector'] : array( 'MaviBelge_Core_Import_Sector_Image_Map', 'inspect_attachment' );
				$state          = MaviBelge_Core_Import_Sector_Image_Map::state_from_raw( $raw, $records, $inspect, $manifestDigest );
				$state['manifest_digest'] = $manifestDigest;
				$state['required']        = MaviBelge_Core_Import_Sector_Image_Map::required_image_sources( $records );
				return $state;
			}
		);
	}

	/** @return MaviBelge_Core_Import_Image_Map_Store Sektör görsel eşlemesi kayıt deposu (atomik option + audit). */
	public function image_map_store() {
		return $this->memoize(
			'image_map_store',
			function () {
				return isset( $this->overrides['image_map_store'] ) ? $this->overrides['image_map_store'] : new MaviBelge_Core_Import_Wp_Image_Map_Store( $this->transaction_for_map() );
			}
		);
	}

	private function transaction_for_map() {
		$tx = $this->transaction();
		return $tx instanceof MaviBelge_Core_Import_Wpdb_Transaction ? $tx : null;
	}

	/** @return MaviBelge_Core_Import_Target_Repository */
	public function repository() {
		return $this->memoize(
			'repository',
			function () {
				$state = $this->image_map_state();
				$map   = $state['valid'] ? $state['mappings'] : array(); // doğrulanmamış map ASLA verilmez
				if ( isset( $this->overrides['repository_factory'] ) && is_callable( $this->overrides['repository_factory'] ) ) {
					return call_user_func( $this->overrides['repository_factory'], $map );
				}
				return new MaviBelge_Core_Import_WordPress_Target_Repository( $map );
			}
		);
	}

	/** @return MaviBelge_Core_Import_Dry_Run_Service */
	public function dry_run_service() {
		return $this->memoize(
			'dry_run_service',
			function () {
				return new MaviBelge_Core_Import_Dry_Run_Service( $this->repository(), $this->manifest_dir() );
			}
		);
	}

	/** @return MaviBelge_Core_Import_Target_Writer */
	public function writer() {
		return $this->memoize(
			'writer',
			function () {
				return isset( $this->overrides['writer'] ) ? $this->overrides['writer'] : new MaviBelge_Core_Import_WordPress_Target_Writer( MaviBelge_Core_Import_Manifest_Loader::logo_dir( $this->manifest_dir() ) );
			}
		);
	}

	/** @return MaviBelge_Core_Import_Transaction */
	public function transaction() {
		return $this->memoize(
			'tx',
			function () {
				return isset( $this->overrides['tx'] ) ? $this->overrides['tx'] : new MaviBelge_Core_Import_Wpdb_Transaction();
			}
		);
	}

	/** @return MaviBelge_Core_Import_Run_Store */
	public function run_store() {
		return $this->memoize(
			'store',
			function () {
				return isset( $this->overrides['store'] ) ? $this->overrides['store'] : new MaviBelge_Core_Import_Wpdb_Run_Store();
			}
		);
	}

	/** @return MaviBelge_Core_Import_Audit_Sink */
	public function audit_sink() {
		return $this->memoize(
			'audit',
			function () {
				return isset( $this->overrides['audit'] ) ? $this->overrides['audit'] : new MaviBelge_Core_Import_WP_Audit_Sink();
			}
		);
	}

	/** @return MaviBelge_Core_Import_Apply_Service */
	public function apply_service() {
		return $this->memoize(
			'apply_service',
			function () {
				return new MaviBelge_Core_Import_Apply_Service( $this->dry_run_service(), $this->writer(), $this->transaction(), $this->run_store(), $this->audit_sink() );
			}
		);
	}

	/** @return MaviBelge_Core_Import_Rollback_Service */
	public function rollback_service() {
		return $this->memoize(
			'rollback_service',
			function () {
				return new MaviBelge_Core_Import_Rollback_Service( $this->repository(), $this->writer(), $this->transaction(), $this->run_store(), $this->audit_sink() );
			}
		);
	}

	/** @return MaviBelge_Core_Import_Page_Publisher Faz 12: taslak sayfaları AYRI, onaylı işlemle yayınlar. */
	public function page_publisher() {
		return $this->memoize(
			'page_publisher',
			function () {
				return new MaviBelge_Core_Import_Page_Publisher( $this->dry_run_service(), $this->writer(), $this->transaction(), $this->run_store(), $this->audit_sink() );
			}
		);
	}

	/**
	 * @return MaviBelge_Core_Import_Fee_Publisher Faz 15: taslak ücretleri AYRI, onaylı işlemle etkinleştirir / geri alır. Görünürlük
	 *   ön kontrolü katalog servisinin AYNI kuralıdır; yayın kararı manifest dizinindeki karar dosyasından okunur.
	 */
	public function fee_publisher() {
		return $this->memoize(
			'fee_publisher',
			function () {
				$blocker = isset( $this->overrides['fee_visibility_blocker'] ) ? $this->overrides['fee_visibility_blocker'] : array( 'MaviBelge_Core_Catalog_Service', 'fee_publication_blocker' );
				$dir     = $this->manifest_dir();
				$loader  = isset( $this->overrides['fee_decisions_loader'] ) ? $this->overrides['fee_decisions_loader'] : function () use ( $dir ) {
					return MaviBelge_Core_Import_Manifest_Loader::load_fee_publication( $dir );
				};
				// Manifest dışı ücret sayımı için salt okunur envanter (WordPress yoksa — saf testler — envanter yok: null).
				if ( array_key_exists( 'fee_inventory', $this->overrides ) ) {
					$inventory = $this->overrides['fee_inventory'];
				} else {
					$inventory = function_exists( 'get_posts' ) ? array( 'MaviBelge_Core_Catalog_Service', 'fee_inventory' ) : null;
				}
				return new MaviBelge_Core_Import_Fee_Publisher( $this->dry_run_service(), $this->writer(), $this->transaction(), $this->run_store(), $this->audit_sink(), $blocker, $loader, $inventory );
			}
		);
	}

	/**
	 * @return MaviBelge_Core_Import_Group_Correction 2026-12-09: mevcut veride YALNIZ meslek grubu alanlarını düzelten dar bakım aracı
	 *   (önizleme / uygula / geri al). Kapılar apply ile aynıdır.
	 */
	public function group_correction() {
		return $this->memoize(
			'group_correction',
			function () {
				$dir   = $this->manifest_dir();
				$store = isset( $this->overrides['group_correction_store'] ) ? $this->overrides['group_correction_store'] : new MaviBelge_Core_Import_WP_Group_Correction_Store();
				$bump  = array_key_exists( 'cache_bump', $this->overrides ) ? $this->overrides['cache_bump'] : ( class_exists( 'MaviBelge_Core_Cache' ) ? array( 'MaviBelge_Core_Cache', 'bump' ) : null );
				return new MaviBelge_Core_Import_Group_Correction(
					$this->dry_run_service(),
					$this->writer(),
					$store,
					$this->transaction(),
					$this->run_store(),
					$this->audit_sink(),
					function () use ( $dir ) {
						return MaviBelge_Core_Import_Manifest_Loader::load_all( $dir );
					},
					function () use ( $dir ) {
						return MaviBelge_Core_Import_Manifest_Loader::load_group_corrections( $dir );
					},
					$bump
				);
			}
		);
	}

	/**
	 * @return MaviBelge_Core_Import_Document_Import 2026-12-10: meslek PDF belgelerini TASLAK `mb_dokuman` olarak aktaran dar araç
	 *   (önizleme / uygula / geri al). Kapılar apply ile aynıdır.
	 */
	public function document_import() {
		return $this->memoize(
			'document_import',
			function () {
				$dir    = $this->manifest_dir();
				$store  = isset( $this->overrides['document_store'] ) ? $this->overrides['document_store'] : new MaviBelge_Core_Import_WP_Document_Store();
				$bump   = array_key_exists( 'cache_bump', $this->overrides ) ? $this->overrides['cache_bump'] : ( class_exists( 'MaviBelge_Core_Cache' ) ? array( 'MaviBelge_Core_Cache', 'bump' ) : null );
				$loader = isset( $this->overrides['documents_loader'] ) ? $this->overrides['documents_loader'] : function () use ( $dir ) {
					return MaviBelge_Core_Import_Manifest_Loader::load_occupation_documents( $dir );
				};
				return new MaviBelge_Core_Import_Document_Import( $store, $this->transaction(), $this->run_store(), $this->audit_sink(), $loader, $bump );
			}
		);
	}

	/**
	 * @return MaviBelge_Core_Import_Tariff_Occupations 2026-12-16: bağlantısız yayında ücretlerden TASLAK meslek kaydı oluşturan dar
	 *   araç (önizleme / uygula / geri al). Veri dizini KULLANMAZ; kapılar apply ile aynıdır.
	 */
	public function tariff_occupations() {
		return $this->memoize(
			'tariff_occupations',
			function () {
				$store = isset( $this->overrides['tariff_occupation_store'] ) ? $this->overrides['tariff_occupation_store'] : new MaviBelge_Core_Import_WP_Tariff_Occupation_Store();
				$bump  = array_key_exists( 'cache_bump', $this->overrides ) ? $this->overrides['cache_bump'] : ( class_exists( 'MaviBelge_Core_Cache' ) ? array( 'MaviBelge_Core_Cache', 'bump' ) : null );
				return new MaviBelge_Core_Import_Tariff_Occupations( $store, $this->transaction(), $this->run_store(), $this->audit_sink(), $bump );
			}
		);
	}

	private function memoize( $key, callable $build ) {
		if ( ! array_key_exists( $key, $this->memo ) ) {
			$this->memo[ $key ] = call_user_func( $build );
		}
		return $this->memo[ $key ];
	}
}
