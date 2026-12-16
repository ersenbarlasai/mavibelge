<?php
/**
 * 2026-12-16 — TARİFEDE OLUP MESLEK KAYDI OLMAYAN MESLEKLER: sektör sayfaları yalnız `mb_yeterlilik` kayıtlarını listeler; 2026
 * tarifesinde MYK kodu bulunmadığı için bağlantısız yayınlanan ücretlerin (19 kayıt; ör. Enerji grubunun tamamı) meslek kaydı
 * yoktu. Bu dar araç, sitedeki bağlantısız yayında ücretlerin KENDİ adı/seviyesi/sektöründen TASLAK meslek kaydı oluşturur ve
 * ücreti o kayda bağlar (önizleme / uygula / geri al).
 *
 * Ayrı veri dosyası yoktur: kaynak, sitedeki ücret kayıtlarıdır (yönetici düzenlemeleri dahil).
 * MYK kodu ASLA üretilmez; alan boş bırakılır, yönetici kurum teyidinden sonra doldurur ve kaydı yayınlar. Taslak meslek
 * ziyaretçiye görünmez ve ücret satırında bağlantı üretmez (MaviBelge_Core_Visibility_Guard), yani uygulama ziyaretçi
 * sayfalarını DEĞİŞTİRMEZ; görünürlük her meslek yayınlandığında başlar.
 *
 * Satır durumu:
 *  - `ready`           : TASLAK oluşturulacak ve ücret bağlanacak.
 *  - `existing`        : aynı ad ve seviyede meslek kaydı zaten var — atlanır (ücret panelden elle bağlanır).
 *  - `duplicate_fee`   : aynı ad ve seviyede birden çok bağlantısız ücret var — hepsi atlanır (eşleme yönetici kararıdır).
 *  - `invalid_fee`     : ücretin adı veya seviyesi boş/geçersiz — atlanır.
 *  - `sector_missing`  : ücretin sektörü sitede yok — atlanır.
 * Bağlanan ücret bir sonraki önizlemede listelenmez; ikinci çalıştırma bu yüzden değişiklik yapmaz.
 *
 * Güvenlik: onay ifadesi `MESLEK EKLE <özet ilk 12>` / `MESLEK EKLEME GERI AL <özet ilk 12>`; import kilidi, tek transaction
 * (oluştur -> bağla -> durum -> audit -> commit), hata olursa tam geri alma. Geri alma yalnız son uygulamanın, o zamandan beri
 * değişmemiş kayıtları için çalışır. Geri alma durumu tek option'dadır (yalnız kimlik ve parmak izi).
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class MaviBelge_Core_Import_Tariff_Occupations {

	const TOOL_VERSION    = '2026-12-16.1';
	const PLAN_SCHEMA     = 'mavibelge-tariff-occupations-plan/1';
	const ROLLBACK_SCHEMA = 'mavibelge-tariff-occupations-rollback/1';
	const STATE_SCHEMA    = 'mavibelge-tariff-occupations-state/1';

	const STATUS_LABELS = array(
		'ready'          => 'Taslak meslek oluşturulacak, ücret bağlanacak',
		'existing'       => 'Aynı ad ve seviyede meslek var — atlanır, ücreti panelden bağlayın',
		'duplicate_fee'  => 'Aynı ad ve seviyede birden çok bağlantısız ücret var — atlanır',
		'invalid_fee'    => 'Ücretin meslek adı veya seviyesi geçersiz — atlanır',
		'sector_missing' => 'Ücretin sektörü sitede yok — atlanır',
	);

	/** @var MaviBelge_Core_Import_Tariff_Occupation_Store */
	private $store;
	/** @var MaviBelge_Core_Import_Transaction */
	private $tx;
	/** @var MaviBelge_Core_Import_Run_Store */
	private $runStore;
	/** @var MaviBelge_Core_Import_Audit_Sink */
	private $audit;
	/** @var callable|null */
	private $cacheBump;

	public function __construct(
		MaviBelge_Core_Import_Tariff_Occupation_Store $store,
		MaviBelge_Core_Import_Transaction $tx,
		MaviBelge_Core_Import_Run_Store $runStore,
		MaviBelge_Core_Import_Audit_Sink $audit,
		callable $cacheBump = null
	) {
		$this->store     = $store;
		$this->tx        = $tx;
		$this->runStore  = $runStore;
		$this->audit     = $audit;
		$this->cacheBump = $cacheBump;
	}

	public static function confirm_phrase( $mode, $digest ) {
		if ( ! MaviBelge_Core_Import_Apply_Plan::is_digest( $digest ) ) {
			return null;
		}
		if ( 'apply' === $mode ) {
			return 'MESLEK EKLE ' . substr( $digest, 0, 12 );
		}
		if ( 'rollback' === $mode ) {
			return 'MESLEK EKLEME GERI AL ' . substr( $digest, 0, 12 );
		}
		return null;
	}

	/**
	 * Audit bağlamının KAPALI doğrulaması (yalnız kayıt kimlikleri ve karar; ad/içerik yok).
	 *
	 * @return array|null Geçerliyse bağlamın kendisi.
	 */
	public static function audit_context( $context ) {
		if ( ! is_array( $context ) || array( 'batch_no', 'items' ) !== array_keys( $context ) || ! is_int( $context['batch_no'] ) || $context['batch_no'] < 0
			|| ! is_array( $context['items'] ) || array() === $context['items'] || array_values( $context['items'] ) !== $context['items'] || count( $context['items'] ) > MaviBelge_Core_Import_Apply_Plan::MAX_BATCH_SIZE ) {
			return null;
		}
		foreach ( $context['items'] as $item ) {
			if ( ! is_array( $item ) || array( 'decision', 'qualification_id', 'fee_id' ) !== array_keys( $item ) || ! in_array( $item['decision'], array( 'create', 'delete' ), true )
				|| ! is_int( $item['qualification_id'] ) || $item['qualification_id'] <= 0 || ! is_int( $item['fee_id'] ) || $item['fee_id'] <= 0 ) {
				return null;
			}
		}
		return $context;
	}

	/* ------------------------------------------------------------------ önizleme */

	/**
	 * SALT OKUNUR önizleme.
	 *
	 * @return array{ok: bool, error_code: string|null, plan_digest: string|null, rows: array[], summary: array, rollback: array, version: string}
	 */
	public function preview() {
		$rows = $this->classify_all();
		if ( null === $rows ) {
			return self::failed( 'lookup_failed' );
		}
		$ready = 0;
		foreach ( $rows as $row ) {
			$ready += 'ready' === $row['status'] ? 1 : 0;
		}
		try {
			$digest = MaviBelge_Core_Import_Hash::hash( array( 'schema' => self::PLAN_SCHEMA, 'version' => self::TOOL_VERSION, 'rows' => $rows ) );
		} catch ( InvalidArgumentException $e ) {
			return self::failed( 'plan_not_available' );
		}
		return array(
			'ok'          => true,
			'error_code'  => null,
			'plan_digest' => $digest,
			'rows'        => $rows,
			'summary'     => array( 'total' => count( $rows ), 'ready' => $ready, 'skipped' => count( $rows ) - $ready ),
			'rollback'    => $this->rollback_view(),
			'version'     => self::TOOL_VERSION,
		);
	}

	/** @return array[]|null */
	private function classify_all() {
		$fees = $this->store->find_unlinked_fees();
		if ( ! is_array( $fees ) ) {
			return null;
		}
		$seen = array();
		foreach ( $fees as $fee ) {
			$key          = $fee['level'] . '|' . $fee['name'];
			$seen[ $key ] = isset( $seen[ $key ] ) ? $seen[ $key ] + 1 : 1;
		}
		$rows = array();
		foreach ( $fees as $fee ) {
			$row = array(
				'fee_id'         => $fee['id'],
				'name'           => $fee['name'],
				'level'          => $fee['level'],
				'sector_slug'    => $fee['sector_slug'],
				'sector_term_id' => 0,
				'existing_id'    => 0,
				'status'         => 'invalid_fee',
			);
			if ( '' !== trim( $fee['name'] ) && 1 === preg_match( '/^[1-8]\z/', $fee['level'] ) ) {
				$term     = '' === $fee['sector_slug'] ? 0 : $this->store->sector_term_id( $fee['sector_slug'] );
				$existing = $this->store->find_qualifications( $fee['name'], $fee['level'] );
				if ( ! is_int( $term ) || ! is_array( $existing ) ) {
					return null;
				}
				$row['sector_term_id'] = $term;
				if ( array() !== $existing ) {
					$row['existing_id'] = $existing[0];
					$row['status']      = 'existing';
				} elseif ( $seen[ $fee['level'] . '|' . $fee['name'] ] > 1 ) {
					$row['status'] = 'duplicate_fee';
				} else {
					$row['status'] = $term > 0 ? 'ready' : 'sector_missing';
				}
			}
			$rows[] = $row;
		}
		return $rows;
	}

	/* ------------------------------------------------------------------ uygula / geri al */

	/** @return array{ok: bool, status: string, error_code: string|null, processed: int, plan_digest: string|null} */
	public function apply_occupations( $confirmDigest ) {
		return $this->guarded( $confirmDigest, 'apply' );
	}

	/** @return array{ok: bool, status: string, error_code: string|null, processed: int, plan_digest: string|null} */
	public function rollback_occupations( $confirmDigest ) {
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
		$pv = $this->preview();
		if ( ! $pv['ok'] ) {
			return self::result( false, 'rejected', $pv['error_code'], 0, $confirmDigest );
		}
		if ( $pv['plan_digest'] !== $confirmDigest ) {
			return self::result( false, 'rejected', 'confirmation_mismatch', 0, $confirmDigest );
		}
		if ( 0 === $pv['summary']['ready'] ) {
			return self::result( true, 'completed', null, 0, $confirmDigest );
		}
		$state = $this->store->get_state();
		if ( null !== $state && ! self::valid_state( $state ) ) {
			return self::result( false, 'rejected', 'state_unreadable', 0, $confirmDigest );
		}
		if ( true !== $this->tx->begin() ) {
			return self::result( false, 'failed', 'transaction_begin_failed', 0, $confirmDigest );
		}
		$items = array();
		$error = null;
		foreach ( $pv['rows'] as $row ) {
			if ( 'ready' !== $row['status'] ) {
				continue;
			}
			$id = $this->store->create_draft_qualification( $row['name'], $row['level'], $row['sector_term_id'] );
			if ( ! is_int( $id ) || $id <= 0 ) {
				$error = is_string( $id ) ? $id : 'qualification_insert_failed';
				break;
			}
			if ( true !== $this->store->set_fee_link( $row['fee_id'], 0, $id ) ) {
				$error = 'fee_link_failed';
				break;
			}
			$fingerprint = $this->store->qualification_fingerprint( $id );
			if ( null === $fingerprint ) {
				$error = 'readback_mismatch';
				break;
			}
			$items[] = array( 'qualification_id' => $id, 'fee_id' => $row['fee_id'], 'fingerprint' => $fingerprint );
		}
		if ( null === $error ) {
			$applies   = null === $state ? array() : $state['applies'];
			$applies[] = array( 'plan_digest' => $confirmDigest, 'items' => $items );
			if ( true !== $this->store->put_state( array( 'schema' => self::STATE_SCHEMA, 'applies' => $applies ) ) ) {
				$error = 'state_write_failed';
			}
		}
		return $this->finish( $error, $items, 'create', MaviBelge_Core_Audit_Log::EVENT_IMPORT_TARIFF_OCCUPATIONS_APPLIED, $confirmDigest );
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
		foreach ( $last['items'] as $item ) {
			if ( true !== $this->store->set_fee_link( $item['fee_id'], $item['qualification_id'], 0 ) ) {
				$error = 'fee_link_failed';
				break;
			}
			if ( true !== $this->store->delete_qualification( $item['qualification_id'] ) ) {
				$error = 'delete_failed';
				break;
			}
		}
		if ( null === $error && true !== $this->store->put_state( array() === $state['applies'] ? null : $state ) ) {
			$error = 'state_write_failed';
		}
		return $this->finish( $error, $last['items'], 'delete', MaviBelge_Core_Audit_Log::EVENT_IMPORT_TARIFF_OCCUPATIONS_ROLLED_BACK, $confirmDigest );
	}

	/** Ortak son: audit -> commit; herhangi bir hata transaction'ın tamamını geri alır. */
	private function finish( $error, array $items, $decision, $event, $confirmDigest ) {
		if ( null === $error ) {
			foreach ( array_chunk( $items, MaviBelge_Core_Import_Apply_Plan::MAX_BATCH_SIZE ) as $i => $chunk ) {
				$audit = array();
				foreach ( $chunk as $item ) {
					$audit[] = array( 'decision' => $decision, 'qualification_id' => $item['qualification_id'], 'fee_id' => $item['fee_id'] );
				}
				if ( true !== $this->audit->record( $event, 0, array( 'batch_no' => $i, 'items' => $audit ) ) ) {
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
			$this->bump_cache();
			return self::result( false, 'failed', $rolledBack ? $error : 'transaction_rollback_failed', 0, $confirmDigest );
		}
		$this->bump_cache();
		return self::result( true, 'completed', null, count( $items ), $confirmDigest );
	}

	private function rollback_view() {
		$none  = array( 'available' => false, 'rollback_digest' => null, 'rows' => array(), 'blocked' => 0 );
		$state = $this->store->get_state();
		if ( ! self::valid_state( $state ) || array() === $state['applies'] ) {
			return $none;
		}
		$last    = $state['applies'][ count( $state['applies'] ) - 1 ];
		$rows    = array();
		$blocked = 0;
		foreach ( $last['items'] as $item ) {
			$same     = $this->store->qualification_fingerprint( $item['qualification_id'] ) === $item['fingerprint'] && $this->store->fee_link( $item['fee_id'] ) === $item['qualification_id'];
			$blocked += $same ? 0 : 1;
			$rows[]   = array( 'qualification_id' => $item['qualification_id'], 'fee_id' => $item['fee_id'], 'status' => $same ? 'restorable' : 'changed_since_apply' );
		}
		try {
			$digest = MaviBelge_Core_Import_Hash::hash( array( 'schema' => self::ROLLBACK_SCHEMA, 'applied' => $last['plan_digest'], 'rows' => $rows ) );
		} catch ( InvalidArgumentException $e ) {
			return $none;
		}
		return array( 'available' => true, 'rollback_digest' => $digest, 'rows' => $rows, 'blocked' => $blocked );
	}

	/* ------------------------------------------------------------------ yardımcılar */

	private static function valid_state( $state ) {
		if ( ! is_array( $state ) || ! isset( $state['schema'], $state['applies'] ) || self::STATE_SCHEMA !== $state['schema'] || ! is_array( $state['applies'] ) ) {
			return false;
		}
		foreach ( $state['applies'] as $apply ) {
			if ( ! is_array( $apply ) || ! isset( $apply['plan_digest'], $apply['items'] ) || ! is_array( $apply['items'] ) ) {
				return false;
			}
			foreach ( $apply['items'] as $item ) {
				if ( ! is_array( $item ) || ! isset( $item['qualification_id'], $item['fee_id'], $item['fingerprint'] ) || ! is_int( $item['qualification_id'] ) || ! is_int( $item['fee_id'] ) || ! is_string( $item['fingerprint'] ) ) {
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

	private static function failed( $code ) {
		return array(
			'ok'          => false,
			'error_code'  => $code,
			'plan_digest' => null,
			'rows'        => array(),
			'summary'     => array( 'total' => 0, 'ready' => 0, 'skipped' => 0 ),
			'rollback'    => array( 'available' => false, 'rollback_digest' => null, 'rows' => array(), 'blocked' => 0 ),
			'version'     => self::TOOL_VERSION,
		);
	}

	private static function result( $ok, $status, $errorCode, $processed, $digest ) {
		return array( 'ok' => $ok, 'status' => $status, 'error_code' => $errorCode, 'processed' => $processed, 'plan_digest' => $digest );
	}
}
