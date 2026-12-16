<?php
/**
 * Faz 6B3 — `MaviBelge_Core_Import_Audit_Sink`'in mevcut
 * `MaviBelge_Core_Audit_Log` üzerine uygulaması.
 *
 * Yalnız EVENTS listesindeki import olayları yazılabilir; context önce kapalı izin listesinden
 * (`MaviBelge_Core_Import_Audit_Context::build()`) geçer, geçmezse HİÇ
 * yazılmaz ve `false` döner (apply/rollback bunu başarısızlık sayar).
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class MaviBelge_Core_Import_WP_Audit_Sink implements MaviBelge_Core_Import_Audit_Sink {

	const OBJECT_TYPE = 'mb_import_run';

	const EVENTS = array(
		MaviBelge_Core_Audit_Log::EVENT_IMPORT_RUN_STARTED,
		MaviBelge_Core_Audit_Log::EVENT_IMPORT_BATCH_COMMITTED,
		MaviBelge_Core_Audit_Log::EVENT_IMPORT_RUN_COMPLETED,
		MaviBelge_Core_Audit_Log::EVENT_IMPORT_RUN_FAILED,
		MaviBelge_Core_Audit_Log::EVENT_IMPORT_ROLLBACK_STARTED,
		MaviBelge_Core_Audit_Log::EVENT_IMPORT_ROLLBACK_COMPLETED,
		MaviBelge_Core_Audit_Log::EVENT_IMPORT_ROLLBACK_FAILED,
		MaviBelge_Core_Audit_Log::EVENT_IMPORT_PAGES_PUBLISHED,
		MaviBelge_Core_Audit_Log::EVENT_IMPORT_FEES_ACTIVATED,
		MaviBelge_Core_Audit_Log::EVENT_IMPORT_FEES_DEACTIVATED,
		MaviBelge_Core_Audit_Log::EVENT_IMPORT_GROUP_CORRECTION_APPLIED,
		MaviBelge_Core_Audit_Log::EVENT_IMPORT_GROUP_CORRECTION_ROLLED_BACK,
		MaviBelge_Core_Audit_Log::EVENT_IMPORT_DOCUMENTS_APPLIED,
		MaviBelge_Core_Audit_Log::EVENT_IMPORT_DOCUMENTS_ROLLED_BACK,
		MaviBelge_Core_Audit_Log::EVENT_IMPORT_TARIFF_OCCUPATIONS_APPLIED,
		MaviBelge_Core_Audit_Log::EVENT_IMPORT_TARIFF_OCCUPATIONS_ROLLED_BACK,
	);

	/** Faz 12: yayın olayı bir import run'ına bağlı değildir. */
	const PUBLISH_OBJECT_TYPE = 'mb_import_pages';

	/** Faz 15: ücret yayını olayları da run'a bağlı değildir. */
	const FEE_PUBLISH_OBJECT_TYPE = 'mb_import_fees';

	/** 2026-12-09: meslek grubu düzeltmesi olayları da run'a bağlı değildir. */
	const GROUP_CORRECTION_OBJECT_TYPE = 'mb_import_groups';

	/** 2026-12-10: meslek PDF belgeleri aktarımı olayları da run'a bağlı değildir (bağlam: kendi kapalı sözlüğü). */
	const DOCUMENT_IMPORT_OBJECT_TYPE = 'mb_import_documents';

	/** 2026-12-16: tarife meslekleri olayları da run'a bağlı değildir (bağlam: kendi kapalı sözlüğü). */
	const TARIFF_OCCUPATIONS_OBJECT_TYPE = 'mb_import_occupations';

	/** Run'a bağlı OLMAYAN (runId = 0) olay => nesne türü. */
	const RUNLESS_EVENTS = array(
		MaviBelge_Core_Audit_Log::EVENT_IMPORT_PAGES_PUBLISHED  => self::PUBLISH_OBJECT_TYPE,
		MaviBelge_Core_Audit_Log::EVENT_IMPORT_FEES_ACTIVATED   => self::FEE_PUBLISH_OBJECT_TYPE,
		MaviBelge_Core_Audit_Log::EVENT_IMPORT_FEES_DEACTIVATED => self::FEE_PUBLISH_OBJECT_TYPE,
		MaviBelge_Core_Audit_Log::EVENT_IMPORT_GROUP_CORRECTION_APPLIED     => self::GROUP_CORRECTION_OBJECT_TYPE,
		MaviBelge_Core_Audit_Log::EVENT_IMPORT_GROUP_CORRECTION_ROLLED_BACK => self::GROUP_CORRECTION_OBJECT_TYPE,
		MaviBelge_Core_Audit_Log::EVENT_IMPORT_DOCUMENTS_APPLIED            => self::DOCUMENT_IMPORT_OBJECT_TYPE,
		MaviBelge_Core_Audit_Log::EVENT_IMPORT_DOCUMENTS_ROLLED_BACK        => self::DOCUMENT_IMPORT_OBJECT_TYPE,
		MaviBelge_Core_Audit_Log::EVENT_IMPORT_TARIFF_OCCUPATIONS_APPLIED     => self::TARIFF_OCCUPATIONS_OBJECT_TYPE,
		MaviBelge_Core_Audit_Log::EVENT_IMPORT_TARIFF_OCCUPATIONS_ROLLED_BACK => self::TARIFF_OCCUPATIONS_OBJECT_TYPE,
	);

	public function ready() {
		return MaviBelge_Core_Audit_Log::table_exists();
	}

	public function record( $event, $runId, array $context ) {
		$isRunless = is_string( $event ) && array_key_exists( $event, self::RUNLESS_EVENTS );
		if ( ! in_array( $event, self::EVENTS, true ) || ! is_int( $runId ) || ( $isRunless ? 0 !== $runId : $runId <= 0 ) ) {
			return false;
		}
		$objectType = $isRunless ? self::RUNLESS_EVENTS[ $event ] : self::OBJECT_TYPE;
		if ( self::DOCUMENT_IMPORT_OBJECT_TYPE === $objectType ) {
			$safe = MaviBelge_Core_Import_Document_Import::audit_context( $context );
		} elseif ( self::TARIFF_OCCUPATIONS_OBJECT_TYPE === $objectType ) {
			$safe = MaviBelge_Core_Import_Tariff_Occupations::audit_context( $context );
		} else {
			$safe = MaviBelge_Core_Import_Audit_Context::build( $context );
		}
		if ( null === $safe ) {
			return false;
		}
		return true === MaviBelge_Core_Audit_Log::record( $event, $objectType, $runId, $safe );
	}
}
