/**
 * Katalog aktarımı — admin orkestrasyonu (Faz 6B4).
 *
 * KARAR MANTIĞI İÇERMEZ: her karar (yetki, sabitler, aşama sırası, digest, onay ifadesi, checkpoint, çakışma) sunucuda
 * verilir. Bu dosya yalnız (1) nonce'lı, kapalı anahtar kümeli POST'ları sırayla gönderir, (2) sunucunun döndürdüğü
 * `checkpoint` ile bir sonraki tek-batch isteğini yapar, (3) çift tıklamada düğmeleri kilitler, (4) sunucu yanıtını
 * YALNIZ textContent ile gösterir (innerHTML yok). Sayfa kapanırsa sunucu run'ı `paused` bırakır; yenilenince "Devam et"
 * düğmesi sunucu durumundan (data-checkpoint) sürdürür.
 */
( function () {
	'use strict';

	var cfg = window.mbImportApply;
	if ( ! cfg ) {
		return;
	}

	var MESSAGES = {
		method_not_post: 'İstek yöntemi POST olmalı.',
		not_https: 'Yönetim isteği HTTPS üzerinden olmalı.',
		not_logged_in: 'Oturum gerekli.',
		missing_capability: 'Yetki eksik (manage_options ve mb_manage_tariff_period gerekir).',
		apply_disabled: 'Apply kapalı: MAVIBELGE_IMPORT_APPLY_ENABLED.',
		admin_apply_disabled: 'Admin apply kapalı: MAVIBELGE_IMPORT_ADMIN_APPLY_ENABLED.',
		environment_not_allowed: 'Ortam türü staging (veya üretim için production) olmalı.',
		production_disabled: 'Üretim apply kapalı.',
		production_host_mismatch: 'Üretim host sabiti bu host ile eşleşmiyor.',
		invalid_nonce: 'Güvenlik anahtarı geçersiz; sayfayı yenileyin.',
		invalid_request: 'Geçersiz istek.',
		unexpected_request_key: 'Geçersiz istek şekli.',
		invalid_stage: 'Geçersiz aşama.',
		invalid_confirmation: 'Geçersiz onay.',
		prerequisite_not_met: 'Önceki aşama tamamlanmadan bu aşama açılamaz.',
		confirmation_phrase_mismatch: 'Onay ifadesi birebir eşleşmiyor.',
		blocked_rows: 'Engelli kayıt var; hiçbir şey yazılmadı.',
		file_changed: 'Paket dosyası önizlemeden sonra değişti; hiçbir şey yazılmadı.',
		changed_since_apply: 'Aktarılan belge sonradan düzenlenmiş; geri alma yapılmadı.',
		nothing_to_rollback: 'Geri alınacak aktarım yok.',
		manifest_unavailable: 'Belge manifesti okunamadı.',
		manifest_invalid: 'Belge manifesti doğrulanamadı.',
		state_unreadable: 'Önceki aktarım durumu okunamadı; hiçbir şey yazılmadı.',
		delete_failed: 'Silme doğrulanamadı; geri alma işlemi geri çevrildi.',
		confirmation_mismatch: 'Plan onaydan sonra değişti; önizlemeyi yenileyin.',
		plan_not_applicable: 'Plan uygulanabilir değil (conflict/blocked/invalid).',
		payload_invalid: 'Yazma yükü doğrulanamadı.',
		unresolved_run_exists: 'Çözülmemiş bir run var; önce onu tamamlayın veya geri alın.',
		locked: 'Başka bir işlem çalışıyor; birkaç saniye sonra tekrar deneyin.',
		stale_request: 'Eski veya tekrarlanan istek; sayfayı yenileyin.',
		run_not_found: 'Run bulunamadı.',
		run_not_resumable: 'Run bu durumda devam ettirilemez.',
		run_not_rollbackable: 'Run bu durumda geri alınamaz.',
		manifest_changed: 'Manifest çalışma sırasında değişti; run durduruldu.',
		map_changed: 'Görsel eşleme çalışma sırasında değişti; run durduruldu.',
		infrastructure_unavailable: 'Altyapı hazır değil (transaction/audit).',
		drift_detected: 'Kullanıcı değişikliği (drift) bulundu; hiçbir kayıt geri alınmadı.',
		finalization_failed: 'Durum kaydı tamamlanamadı; run durumunu listeden kontrol edin.',
		toctou_drift: 'Hedef planlamadan sonra değişti; batch yazılmadı.',
		run_start_failed: 'Run başlatılamadı.',
		run_create_failed: 'Run oluşturulamadı.',
		publish_staging_only: 'Yayınlama yalnız staging ortamında yapılabilir.',
		plan_not_available: 'Sayfa planı okunamadı.',
		transaction_begin_failed: 'Transaction başlatılamadı; hiçbir sayfa yayınlanmadı.',
		write_failed: 'Yayın yazılamadı; batch geri alındı.',
		readback_mismatch: 'Yayın sonrası doğrulama tutmadı; batch geri alındı.',
		audit_failed: 'Audit yazılamadı; batch geri alındı.',
		commit_failed: 'Commit başarısız; batch geri alındı.',
		transaction_rollback_failed: 'Veritabanı geri alma başarısız; yeni oluşturulan dosyalar bilerek SİLİNMEDİ. Sistem yöneticisi incelemeli.',
		side_effect_scope_failed: 'Dosya yan etki kapsamı açılamadı; batch geri alındı.',
		side_effect_cleanup_failed: 'Batch geri alındı ancak yeni oluşturulan logo dosyaları temizlenemedi. Sistem yöneticisi uploads dizinini incelemeli.',
		side_effect_attachment_still_present: 'Batch geri alındı ancak dosya temizliği doğrulanamadı (attachment hâlâ görünüyor); dosya silinmedi.',
		side_effect_file_referenced: 'Batch geri alındı ancak dosya başka bir kayıtça kullanıldığı için silinmedi.',
		side_effect_path_rejected: 'Batch geri alındı ancak dosya yolu güvenlik sınırı dışında olduğu için silinmedi.',
		catalog_manifests_unavailable: 'Katalog manifestleri (sectors/qualifications/fees.manifest.json) okunamadı veya doğrulanamadı; hiçbir kayıt değiştirilmedi.',
		decisions_unavailable: 'Ücret yayın kararı dosyası (fee-publication.manifest.json) okunamadı; hiçbir kayıt değiştirilmedi.',
		decisions_invalid: 'Ücret yayın kararı dosyası doğrulanamadı (ücret manifestiyle uyuşmuyor); hiçbir kayıt değiştirilmedi.',
		not_publicly_valid: 'Kayıt yayın anında ziyaretçiye görünür durumda değil; batch yazılmadı.',
		corrections_unavailable: 'Grup düzeltme dosyası (tariff-group-corrections.json) okunamadı; hiçbir kayıt değiştirilmedi.',
		corrections_invalid: 'Grup düzeltme dosyası eklentideki düzeltme sürümüyle birebir değil; hiçbir kayıt değiştirilmedi.',
		manifest_not_corrected: 'Manifestler düzeltilmiş grupları taşımıyor (eski veri paketi); hiçbir kayıt değiştirilmedi.',
		blocked_rows: 'Önizlemede engelli kayıt var; hiçbir kayıt değiştirilmedi.',
		previous_state_exists: 'Önceki grup düzeltmesinin geri alma kaydı duruyor; önce önizleyin.',
		nothing_to_rollback: 'Geri alınacak grup düzeltmesi yok.',
		changed_since_apply: 'Düzeltmeden sonra değişen kayıt var; geri alma yapılmadı.',
		toctou_drift: 'Kayıt önizlemeden sonra değişti; işlem geri alındı.',
		state_write_failed: 'Geri alma kaydı yazılamadı; işlem geri alındı.',
		state_unreadable: 'Kayıt durumu okunamadı; işlem geri alındı.',
		term_in_use: 'Oluşturulan grup terimi başka içerikte kullanılıyor; geri alma yapılmadı.'
	};

	var busy = false;
	var statusBox = document.getElementById( 'mb-import-status' );

	function message( code ) {
		if ( ! code ) {
			return '';
		}
		return MESSAGES[ code ] ? MESSAGES[ code ] + ' (' + code + ')' : 'İşlem reddedildi (' + code + ').';
	}

	function show( text, kind ) {
		if ( ! statusBox ) {
			return;
		}
		statusBox.style.display = 'block';
		statusBox.className = 'notice inline notice-' + ( kind || 'info' );
		statusBox.firstChild.textContent = text;
	}

	function lock( on ) {
		busy = on;
		var buttons = document.querySelectorAll( '#mb-import-apply-title ~ * button, #mb-import-apply-title ~ * select' );
		Array.prototype.forEach.call( buttons, function ( b ) {
			b.disabled = on;
		} );
	}

	/** Kapalı anahtar kümesi: action + nonce + çağıranın alanları; başka HİÇBİR alan gönderilmez. */
	function post( name, fields ) {
		var body = new URLSearchParams();
		body.append( 'action', cfg.actions[ name ] );
		body.append( cfg.nonceField, cfg.nonces[ name ] );
		Object.keys( fields || {} ).forEach( function ( key ) {
			var value = fields[ key ];
			if ( value !== null && typeof value === 'object' ) {
				Object.keys( value ).forEach( function ( sub ) {
					body.append( key + '[' + sub + ']', String( value[ sub ] ) );
				} );
			} else {
				body.append( key, String( value ) );
			}
		} );
		return window.fetch( cfg.ajaxUrl, {
			method: 'POST',
			credentials: 'same-origin',
			headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
			body: body.toString()
		} ).then( function ( response ) {
			return response.json().catch( function () {
				return { ok: false, error_code: 'invalid_request' };
			} );
		} ).catch( function () {
			return { ok: false, error_code: 'network_error' };
		} );
	}

	function el( id ) {
		return document.getElementById( id );
	}

	function clear( node ) {
		while ( node.firstChild ) {
			node.removeChild( node.firstChild );
		}
	}

	function line( parent, text, tag ) {
		var node = document.createElement( tag || 'p' );
		node.textContent = text;
		parent.appendChild( node );
		return node;
	}

	function progress( data ) {
		var box = el( 'mb-progress' );
		if ( ! box ) {
			return;
		}
		box.style.display = 'block';
		var bar = el( 'mb-progress-bar' );
		bar.max = Math.max( 1, data.total || 1 );
		bar.value = data.committed || 0;
		el( 'mb-progress-text' ).textContent = 'Durum: ' + data.status + ' — ' + ( data.committed || 0 ) + '/' + ( data.total || 0 ) + ' kayıt, checkpoint ' + ( data.checkpoint || 0 ) + ', kalan ' + ( data.remaining || 0 );
	}

	/** Sunucu `paused`/`rollback_paused` dönmeye devam ettikçe bir sonraki tek-batch isteğini gönderir. */
	function advanceLoop( kind, uid, checkpoint ) {
		var action = kind === 'apply' ? 'advance_apply' : 'advance_rollback';
		var pausedStatus = kind === 'apply' ? 'paused' : 'rollback_paused';
		return post( action, { run_uid: uid, expected_checkpoint: checkpoint } ).then( function ( data ) {
			if ( data && typeof data.status === 'string' ) {
				progress( data );
			}
			if ( ! data || ! data.ok ) {
				show( message( data && data.error_code ) + ( data && data.status ? ' — durum: ' + data.status : '' ), 'error' );
				return data;
			}
			if ( data.status === pausedStatus ) {
				return advanceLoop( kind, uid, data.checkpoint );
			}
			show( kind === 'apply' ? 'Apply tamamlandı (' + data.status + ').' : 'Geri alma tamamlandı (' + data.status + ').', 'success' );
			return data;
		} );
	}

	function finish( promise ) {
		return promise.then( function () {
			lock( false );
			window.setTimeout( function () {
				window.location.reload();
			}, 1200 );
		} );
	}

	/* ---------------- sektör görsel eşleme (Ortam Kütüphanesi) ---------------- */
	var frame = null;
	document.addEventListener( 'click', function ( event ) {
		var target = event.target;
		if ( ! target || ! target.classList ) {
			return;
		}
		if ( target.classList.contains( 'mb-pick-image' ) && window.wp && window.wp.media ) {
			event.preventDefault();
			var row = target.closest( 'tr' );
			frame = window.wp.media( { title: 'Sektör görselini seçin', library: { type: 'image' }, multiple: false, button: { text: 'Bu görseli kullan' } } );
			frame.on( 'select', function () {
				var attachment = frame.state().get( 'selection' ).first().toJSON();
				row.querySelector( '.mb-image-input' ).value = String( attachment.id );
				row.querySelector( '.mb-image-id' ).textContent = String( attachment.id );
				var preview = row.querySelector( '.mb-image-preview' );
				clear( preview );
				if ( attachment.sizes && attachment.sizes.thumbnail && attachment.sizes.thumbnail.url ) {
					var img = document.createElement( 'img' );
					img.src = attachment.sizes.thumbnail.url;
					img.alt = '';
					img.width = 60;
					preview.appendChild( img );
				}
			} );
			frame.open();
		}
	} );

	var saveBtn = el( 'mb-save-image-map' );
	if ( saveBtn ) {
		saveBtn.addEventListener( 'click', function () {
			if ( busy ) {
				return;
			}
			var mappings = {};
			var complete = true;
			Array.prototype.forEach.call( document.querySelectorAll( '#mb-image-map-table tbody tr' ), function ( row ) {
				var value = row.querySelector( '.mb-image-input' ).value;
				if ( ! /^[1-9][0-9]*$/.test( value ) ) {
					complete = false;
				}
				mappings[ row.getAttribute( 'data-slug' ) ] = value;
			} );
			if ( ! complete ) {
				show( 'Bütün sektörler için görsel seçin.', 'warning' );
				return;
			}
			lock( true );
			post( 'save_sector_image_map', { mappings: mappings } ).then( function ( data ) {
				if ( data && data.ok ) {
					show( 'Eşleme doğrulandı ve kaydedildi.', 'success' );
				} else if ( data && Array.isArray( data.error_codes ) && data.error_codes.length ) {
					show( 'Eşleme kaydedilmedi: ' + data.error_codes.join( ', ' ), 'error' );
				} else {
					show( 'Eşleme kaydedilmedi. ' + message( data && data.error_code ), 'error' );
				}
				lock( false );
			} );
		} );
	}

	/* ---------------- aşama önizleme + apply ---------------- */
	var lastPreview = null;
	var previewBtn = el( 'mb-preview-stage' );
	if ( previewBtn ) {
		previewBtn.addEventListener( 'click', function () {
			if ( busy ) {
				return;
			}
			lock( true );
			var stage = el( 'mb-stage' ).value;
			post( 'preview_stage', { stage: stage } ).then( function ( data ) {
				lock( false );
				var box = el( 'mb-preview-result' );
				clear( box );
				box.style.display = 'block';
				el( 'mb-apply-confirm' ).style.display = 'none';
				lastPreview = null;
				if ( ! data || data.ok !== true ) {
					show( message( data && data.error_code ), 'error' );
					return;
				}
				var s = data.summary;
				line( box, 'Aşama: ' + data.stage + ' — toplam ' + s.total + ': create ' + s.operations.create + ', update ' + s.operations.update + ', unchanged ' + s.operations.unchanged + ', conflict ' + s.operations.conflict + ', blocked ' + s.operations.blocked + ', invalid ' + s.operations.invalid + '.' );
				line( box, 'Uygulanabilir: ' + ( data.eligible ? 'EVET' : 'HAYIR' ) + ' — yazılacak ' + data.writes + ', değişmeyen ' + data.noops + '. Önkoşul: ' + ( data.prerequisites.met ? 'karşılandı' : 'KARŞILANMADI' + ( data.prerequisites.requires ? ' (' + data.prerequisites.requires + ' gerekli)' : '' ) ) + '.' );
				line( box, 'Plan özeti: ' + data.plan_digest );
				if ( data.map ) {
					line( box, 'Görsel eşleme: ' + ( data.map.present ? ( data.map.valid ? 'geçerli' : 'geçersiz' ) : 'yok' ) + ' (' + data.map.mapped + '/' + data.map.required + ').' );
				}
				( data.notices || [] ).forEach( function ( notice ) {
					line( box, ( notice.blocking ? '[YAYIN BEKLETİLİR] ' : '[UYARI] ' ) + notice.title + ' — kurum kararı bekliyor: ' + notice.pending.join('; ') );
				} );
				var counts = {};
				data.entries.forEach( function ( entry ) {
					var key = entry.type + ' → ' + entry.decision + ( entry.reason ? ' (' + entry.reason + ')' : '' );
					counts[ key ] = ( counts[ key ] || 0 ) + 1;
				} );
				var list = document.createElement( 'ul' );
				Object.keys( counts ).forEach( function ( key ) {
					line( list, key + ': ' + counts[ key ], 'li' );
				} );
				box.appendChild( list );
				if ( data.eligible && data.prerequisites.met && data.writes > 0 ) {
					lastPreview = data;
					el( 'mb-apply-phrase-hint' ).textContent = 'UYGULA ' + data.stage + ' ' + data.plan_digest.substr( 0, 12 );
					el( 'mb-apply-phrase' ).value = '';
					el( 'mb-apply-confirm' ).style.display = 'block';
				}
			} );
		} );
	}

	var startBtn = el( 'mb-start-apply' );
	if ( startBtn ) {
		startBtn.addEventListener( 'click', function () {
			if ( busy || ! lastPreview ) {
				return;
			}
			lock( true );
			var preview = lastPreview;
			post( 'start_apply', { stage: preview.stage, plan_digest: preview.plan_digest, confirm_phrase: el( 'mb-apply-phrase' ).value } ).then( function ( data ) {
				if ( ! data || ! data.ok ) {
					show( message( data && data.error_code ), 'error' );
					lock( false );
					return;
				}
				if ( data.status === 'noop' ) {
					show( 'Yazılacak kayıt yok.', 'info' );
					lock( false );
					return;
				}
				progress( data );
				finish( advanceLoop( 'apply', data.run_uid, data.checkpoint ) );
			} );
		} );
	}

	/* ---------------- sayfa yayınlama (Faz 12; ayrı, açık onaylı, yalnız staging) ---------------- */
	var lastPublish = null;
	var REASON_TEXT = {
		ready: 'yayına hazır (taslak)',
		published: 'yayında',
		held_pending_decision: 'BEKLETİLİYOR — kurum kararı bekliyor',
		content_not_ready: 'BEKLETİLİYOR — içerik kayıtları (SSS/referans) henüz oluşmadı veya yayınlanmadı',
		not_created: 'henüz oluşturulmadı (önce pages aşaması)',
		not_unchanged: 'içerik manifestten sapmış',
		unexpected_status: 'beklenmeyen durum'
	};

	function publishLoop( digest, expected ) {
		return post( 'publish_pages', { plan_digest: digest, confirm_phrase: el( 'mb-publish-phrase' ).value, expected_remaining: expected } ).then( function ( data ) {
			if ( ! data || ! data.ok ) {
				show( message( data && data.error_code ), 'error' );
				return data;
			}
			show( 'Yayınlanan (bu istek): ' + data.published + ', kalan hazır: ' + data.remaining + '.', data.status === 'completed' ? 'success' : 'info' );
			if ( data.status === 'paused' ) {
				return publishLoop( digest, data.remaining );
			}
			return data;
		} );
	}

	var previewPublishBtn = el( 'mb-preview-publish' );
	if ( previewPublishBtn ) {
		previewPublishBtn.addEventListener( 'click', function () {
			if ( busy ) {
				return;
			}
			lock( true );
			post( 'preview_publish', {} ).then( function ( data ) {
				lock( false );
				var box = el( 'mb-publish-result' );
				clear( box );
				box.style.display = 'block';
				el( 'mb-publish-confirm' ).style.display = 'none';
				lastPublish = null;
				if ( ! data || data.ok !== true ) {
					show( message( data && data.error_code ), 'error' );
					return;
				}
				var s = data.summary;
				line( box, 'Toplam ' + s.total + ' sayfa: hazır ' + s.ready + ', yayında ' + s.published + ', bekletilen (kurum kararı) ' + s.held_pending_decision + ', içerik bekleyen ' + s.content_not_ready + ', oluşturulmamış ' + s.not_created + ', sapmış ' + s.not_unchanged + ', beklenmeyen ' + s.unexpected_status + '.' );
				line( box, 'Yayın planı özeti: ' + data.plan_digest );
				var table = document.createElement( 'table' );
				table.className = 'widefat striped';
				var head = document.createElement( 'tr' );
				[ 'Sayfa', 'Slug', 'Kaynak', 'Durum', 'Yayın', 'Bekleyen kurum kararları' ].forEach( function ( h ) {
					line( head, h, 'th' );
				} );
				table.appendChild( head );
				data.rows.forEach( function ( row ) {
					var tr = document.createElement( 'tr' );
					line( tr, row.title, 'td' );
					line( tr, row.slug, 'td' );
					line( tr, row.source_file, 'td' );
					line( tr, row.status || '—', 'td' );
					line( tr, REASON_TEXT[ row.reason ] || row.reason, 'td' );
					var cell = document.createElement( 'td' );
					row.pending.forEach( function ( p ) {
						line( cell, ( p.blocking ? '[BLOKLAYICI] ' : '' ) + p.label, 'div' );
					} );
					tr.appendChild( cell );
					table.appendChild( tr );
				} );
				box.appendChild( table );
				if ( s.ready > 0 ) {
					lastPublish = data;
					el( 'mb-publish-phrase-hint' ).textContent = data.phrase;
					el( 'mb-publish-phrase' ).value = '';
					el( 'mb-publish-confirm' ).style.display = 'block';
				}
			} );
		} );
	}

	var startPublishBtn = el( 'mb-start-publish' );
	if ( startPublishBtn ) {
		startPublishBtn.addEventListener( 'click', function () {
			if ( busy || ! lastPublish ) {
				return;
			}
			lock( true );
			finish( publishLoop( lastPublish.plan_digest, lastPublish.summary.ready ) );
		} );
	}

	/* ---------------- ücret yayını (Faz 15; ayrı, açık onaylı; apply kapıları) ---------------- */
	var lastFeePublish = null;
	var FEE_REASON_TEXT = {
		ready: 'yayına hazır (taslak)',
		published: 'yayında',
		held_pending_decision: 'BEKLETİLİYOR — kurum kararı bekliyor',
		not_created: 'henüz oluşturulmadı (önce all aşaması)',
		not_unchanged: 'panelden değiştirilmiş veya manifestten sapmış — atlanır',
		not_publicly_valid: 'ziyaretçiye görünmez durumda — atlanır',
		unexpected_status: 'beklenmeyen durum'
	};

	function feeLoop( action, phraseId, digest, expected ) {
		return post( action, { plan_digest: digest, confirm_phrase: el( phraseId ).value, expected_remaining: expected } ).then( function ( data ) {
			if ( ! data || ! data.ok ) {
				show( message( data && data.error_code ), 'error' );
				return data;
			}
			show( 'İşlenen (bu istek): ' + data.processed + ', kalan: ' + data.remaining + '.', data.status === 'completed' ? 'success' : 'info' );
			if ( data.status === 'paused' ) {
				return feeLoop( action, phraseId, digest, data.remaining );
			}
			return data;
		} );
	}

	var previewFeeBtn = el( 'mb-preview-fee-publish' );
	if ( previewFeeBtn ) {
		previewFeeBtn.addEventListener( 'click', function () {
			if ( busy ) {
				return;
			}
			lock( true );
			post( 'preview_fee_publish', {} ).then( function ( data ) {
				lock( false );
				var box = el( 'mb-fee-publish-result' );
				clear( box );
				box.style.display = 'block';
				el( 'mb-fee-publish-confirm' ).style.display = 'none';
				lastFeePublish = null;
				if ( ! data || data.ok !== true ) {
					show( message( data && data.error_code ), 'error' );
					if ( data && data.load_errors && data.load_errors.length ) {
						line( box, 'Okunamayan/doğrulanamayan dosyalar (hiçbir kayıt değiştirilmedi):' );
						data.load_errors.forEach( function ( e ) {
							line( box, '• ' + e, 'div' );
						} );
					}
					if ( data && data.required_files ) {
						line( box, 'Ücret yayınının manifest dizininde gerektirdiği dosyalar: ' + data.required_files.join( ', ' ) + '.' );
					}
					return;
				}
				var s = data.summary;
				line( box, 'Toplam ' + s.total + ' ücret (' + s.options_total + ' fiyat seçeneği): hazır ' + s.ready + ', yayında ' + s.published + ' (bu araçla geri alınabilir ' + s.deactivatable + '), bekletilen ' + s.held_pending_decision + ', sapmış ' + s.not_unchanged + ', görünmez ' + s.not_publicly_valid + ', oluşturulmamış ' + s.not_created + ', beklenmeyen ' + s.unexpected_status + '.' );
				line( box, 'Yayın kararı: yayına uygun ' + s.decision_publish + ' (' + s.options_publish + ' seçenek), bekletilen ' + s.decision_hold + '. Bağlantısız ücret: ' + s.unlinked + ' (yayınlanabilir/yayında ' + s.unlinked_publishable + ').' );
				var g = s.publish_gap;
				var gapTotal = g.not_created + g.not_unchanged + g.not_publicly_valid + g.unexpected_status;
				line( box, 'Gerçek kayıtlardan hesaplandı. Yayına uygun ' + s.decision_publish + ' kayıttan hazır/yayında olan: ' + ( s.decision_publish - gapTotal ) +( gapTotal ? '; ' + gapTotal + ' kayıt şu nedenle değil: oluşturulmamış ' + g.not_created + ', sapmış ' + g.not_unchanged + ', görünmez ' + g.not_publicly_valid + ', beklenmeyen durum ' + g.unexpected_status + '.' : '.' ) );
				var nu = Object.keys( s.not_unchanged_by_import_decision || {} );
				if ( nu.length ) {
					line( box, 'Sapmış kayıtların aktarım kararı: ' + nu.map( function ( k ) {
						return k + ' ' + s.not_unchanged_by_import_decision[ k ];
					} ).join( ', ' ) + ' (update: sunucudaki kayıt eski manifestten; conflict: panelden değişmiş; blocked/invalid: bağımlılık eksik).' );
				}
				if ( s.held_but_published ) {
					line( box, 'UYARI: bekletilen ' + s.held_but_published + ' kayıt şu an yayında/aktif (araç dokunmaz; kurum kararıyla elle ele alın).' );
				}
				if ( data.inventory ) {
					var inv = data.inventory;
					line( box, 'Sitedeki ücret kaydı: ' + inv.site_total + ' (ziyaretçiye görünen ' + inv.site_visible + '); manifest dışı ' + inv.outside_manifest + ' (görünen ' + inv.outside_manifest_visible + ') — bu araç manifest dışı kayıtlara dokunmaz.' + ( inv.truncated ? ' (Liste üst sınırda kesildi.)' : '' ) );
					if ( inv.outside_rows.length ) {
						var ot = document.createElement( 'table' );
						ot.className = 'widefat striped';
						var oh = document.createElement( 'tr' );
						[ 'Manifest dışı kayıt (ID)', 'Başlık', 'Durum', 'Kaynak anahtarı', 'Ziyaretçiye görünür' ].forEach( function ( h ) {
							line( oh, h, 'th' );
						} );
						ot.appendChild( oh );
						inv.outside_rows.forEach( function ( r ) {
							var tr = document.createElement( 'tr' );
							line( tr, String( r.id ), 'td' );
							line( tr, r.title, 'td' );
							line( tr, ( r.post_status || '—' ) + ' / ' + ( r.record_status || '—' ), 'td' );
							line( tr, r.has_source_key ? 'manifestte olmayan anahtar' : 'yok', 'td' );
							line( tr, r.visible ? 'evet' : 'hayır', 'td' );
							ot.appendChild( tr );
						} );
						box.appendChild( ot );
					}
				}
				line( box, 'Ücret yayın planı özeti: ' + data.plan_digest );
				var table = document.createElement( 'table' );
				table.className = 'widefat striped';
				var head = document.createElement( 'tr' );
				[ 'Meslek', 'Seviye', 'Sektör', 'MYK kodu', 'Seçenek', 'Durum', 'Yayın', 'Not' ].forEach( function ( h ) {
					line( head, h, 'th' );
				} );
				table.appendChild( head );
				data.rows.forEach( function ( row ) {
					var tr = document.createElement( 'tr' );
					line( tr, row.profession_name, 'td' );
					line( tr, String( row.level ), 'td' );
					line( tr, row.sector_slug, 'td' );
					line( tr, row.linked ? row.qualification_code : 'Bağlantısız', 'td' );
					line( tr, String( row.option_count ), 'td' );
					line( tr, ( row.post_status || '—' ) + ' / ' + ( row.record_status || '—' ), 'td' );
					line( tr, ( FEE_REASON_TEXT[ row.reason ] || row.reason ) + ( row.reason === 'not_unchanged' && row.import_decision ? ' (aktarım kararı: ' + row.import_decision + ')' : '' ), 'td' );
					var cell = document.createElement( 'td' );
					row.holds.forEach( function ( h ) {
						line( cell, h.label, 'div' );
					} );
					if ( row.blocker ) {
						line( cell, row.blocker, 'div' );
					}
					tr.appendChild( cell );
					table.appendChild( tr );
				} );
				box.appendChild( table );
				if ( s.ready > 0 || s.deactivatable > 0 ) {
					lastFeePublish = data;
					el( 'mb-fee-activate-phrase-hint' ).textContent = data.activate_phrase;
					el( 'mb-fee-deactivate-phrase-hint' ).textContent = data.deactivate_phrase;
					el( 'mb-fee-activate-phrase' ).value = '';
					el( 'mb-fee-deactivate-phrase' ).value = '';
					el( 'mb-fee-publish-confirm' ).style.display = 'block';
				}
			} );
		} );
	}

	var startFeeActivate = el( 'mb-start-fee-activate' );
	if ( startFeeActivate ) {
		startFeeActivate.addEventListener( 'click', function () {
			if ( busy || ! lastFeePublish ) {
				return;
			}
			lock( true );
			finish( feeLoop( 'activate_fees', 'mb-fee-activate-phrase', lastFeePublish.plan_digest, lastFeePublish.summary.ready ) );
		} );
	}

	var startFeeDeactivate = el( 'mb-start-fee-deactivate' );
	if ( startFeeDeactivate ) {
		startFeeDeactivate.addEventListener( 'click', function () {
			if ( busy || ! lastFeePublish ) {
				return;
			}
			lock( true );
			finish( feeLoop( 'deactivate_fees', 'mb-fee-deactivate-phrase', lastFeePublish.plan_digest, lastFeePublish.summary.deactivatable ) );
		} );
	}

	/* ---------------- meslek grubu düzeltmesi (2026-12-09) ---------------- */
	var lastGroupPreview = null;
	var TYPE_LABELS = { sector: 'Grup', qualification: 'Yeterlilik', fee: 'Ücret' };

	function groupText( v ) {
		if ( v === null || v === undefined ) {
			return '—';
		}
		if ( Array.isArray( v ) ) {
			return v.join( ' + ' ) || '—';
		}
		if ( typeof v === 'object' ) {
			return Object.keys( v ).map( function ( k ) {
				var s = String( v[ k ] );
				return k + ': ' + ( s.length > 40 ? s.substr( 0, 40 ) + '…' : ( s || '(boş)' ) );
			} ).join( '; ' );
		}
		return String( v );
	}

	var previewGroupBtn = el( 'mb-preview-group-correction' );
	if ( previewGroupBtn ) {
		previewGroupBtn.addEventListener( 'click', function () {
			if ( busy ) {
				return;
			}
			lock( true );
			post( 'preview_group_correction', {} ).then( function ( data ) {
				lock( false );
				var box = el( 'mb-group-correction-result' );
				clear( box );
				box.style.display = 'block';
				el( 'mb-group-correction-confirm' ).style.display = 'none';
				el( 'mb-group-rollback-confirm' ).style.display = 'none';
				lastGroupPreview = null;
				if ( ! data || data.ok !== true ) {
					show( message( data && data.error_code ), 'error' );
					( ( data && data.load_errors ) || [] ).forEach( function ( e ) {
						line( box, '• ' + e, 'div' );
					} );
					return;
				}
				var s = data.summary;
				line( box, 'Düzeltme ' + data.version + ': ' + s.total + ' satır — uygulanacak ' + s.ready + ', zaten düzeltilmiş ' + s.applied + ', engelli ' + s.blocked + '.' );
				var table = document.createElement( 'table' );
				table.className = 'widefat striped';
				var head = document.createElement( 'tr' );
				[ 'Tür', 'Kayıt ID', 'Kayıt', 'Eski', 'Yeni', 'Değişen alanlar', 'Durum', 'Taban hash (eski → yeni)', 'Yayın işareti' ].forEach( function ( h ) {
					line( head, h, 'th' );
				} );
				var thead = document.createElement( 'thead' );
				thead.appendChild( head );
				table.appendChild( thead );
				var tbody = document.createElement( 'tbody' );
				data.rows.forEach( function ( r ) {
					var tr = document.createElement( 'tr' );
					line( tr, TYPE_LABELS[ r.type ] || r.type, 'td' );
					line( tr, r.target_id ? String( r.target_id ) : ( r.action === 'create' ? 'yeni' : '—' ), 'td' );
					line( tr, ( r.name ? r.name + ( r.level ? ' (Seviye ' + r.level + ')' : '' ) + ( r.code ? ' — ' + r.code : '' ) + ' · ' : '' ) + r.source_key, 'td' );
					line( tr, groupText( r.from ), 'td' );
					line( tr, groupText( r.to ), 'td' );
					line( tr, r.changed_fields && r.changed_fields.length ? r.changed_fields.join( ', ' ) : '—', 'td' );
					line( tr, r.status_label + ( r.blocker ? ' (engel)' : '' ), 'td' );
					line( tr, ( r.stored_hash || '—' ) + ' → ' + ( r.new_hash || '—' ), 'td' );
					line( tr, r.marker_rebind === true ? 'yeni özete bağlanır' : ( r.marker_rebind === false ? 'değişmez' : '—' ), 'td' );
					tbody.appendChild( tr );
				} );
				table.appendChild( tbody );
				box.appendChild( table );
				if ( data.apply_phrase ) {
					lastGroupPreview = data;
					el( 'mb-group-apply-phrase-hint' ).textContent = data.apply_phrase;
					el( 'mb-group-apply-phrase' ).value = '';
					el( 'mb-group-correction-confirm' ).style.display = 'block';
				} else if ( s.blocked > 0 ) {
					show( 'Engelli kayıt var; düzeltme uygulanmaz. Engeli giderip yeniden önizleyin.', 'warning' );
				}
				if ( data.rollback && data.rollback.available ) {
					line( box, 'Geri alınabilir son düzeltme: ' + data.rollback.rows.length + ' kayıt, değişmiş ' + data.rollback.blocked + '.' );
					if ( data.rollback_phrase ) {
						lastGroupPreview = lastGroupPreview || data;
						el( 'mb-group-rollback-phrase-hint' ).textContent = data.rollback_phrase;
						el( 'mb-group-rollback-phrase' ).value = '';
						el( 'mb-group-rollback-confirm' ).style.display = 'block';
					}
				}
			} );
		} );
	}

	function groupFinish( data, okText ) {
		if ( ! data || ! data.ok ) {
			show( message( data && data.error_code ), 'error' );
			return data;
		}
		show( okText + ' İşlenen kayıt: ' + data.processed + '.', 'success' );
		return data;
	}

	var startGroupApply = el( 'mb-start-group-apply' );
	if ( startGroupApply ) {
		startGroupApply.addEventListener( 'click', function () {
			if ( busy || ! lastGroupPreview || ! lastGroupPreview.apply_phrase ) {
				return;
			}
			lock( true );
			finish( post( 'apply_group_correction', { plan_digest: lastGroupPreview.plan_digest, confirm_phrase: el( 'mb-group-apply-phrase' ).value } ).then( function ( data ) {
				return groupFinish( data, 'Grup düzeltmesi uygulandı.' );
			} ) );
		} );
	}

	var startGroupRollback = el( 'mb-start-group-rollback' );
	if ( startGroupRollback ) {
		startGroupRollback.addEventListener( 'click', function () {
			if ( busy || ! lastGroupPreview || ! lastGroupPreview.rollback_phrase ) {
				return;
			}
			lock( true );
			finish( post( 'rollback_group_correction', { rollback_digest: lastGroupPreview.rollback.rollback_digest, confirm_phrase: el( 'mb-group-rollback-phrase' ).value } ).then( function ( data ) {
				return groupFinish( data, 'Grup düzeltmesi geri alındı.' );
			} ) );
		} );
	}

	/* ---------------- meslek belgeleri (PDF) aktarımı (2026-12-10) ---------------- */
	var lastDocumentPreview = null;
	var DOC_TYPE_LABELS = { inceleme_talimati: 'İnceleme Talimatı', inceleme_formu: 'İnceleme Formu', belgelendirme_programi: 'Belgelendirme Programı' };

	function kib( bytes ) {
		return ( Math.round( ( bytes / 1024 ) * 10 ) / 10 ) + ' KB';
	}

	var previewDocumentBtn = el( 'mb-preview-document-import' );
	if ( previewDocumentBtn ) {
		previewDocumentBtn.addEventListener( 'click', function () {
			if ( busy ) {
				return;
			}
			lock( true );
			post( 'preview_document_import', {} ).then( function ( data ) {
				lock( false );
				var box = el( 'mb-document-import-result' );
				clear( box );
				box.style.display = 'block';
				el( 'mb-document-import-confirm' ).style.display = 'none';
				el( 'mb-document-rollback-confirm' ).style.display = 'none';
				lastDocumentPreview = null;
				if ( ! data || data.ok !== true ) {
					show( message( data && data.error_code ), 'error' );
					( ( data && data.load_errors ) || [] ).forEach( function ( e ) {
						line( box, '• ' + e, 'div' );
					} );
					return;
				}
				var s = data.summary;
				line( box, 'Aktarım ' + data.version + ': ' + s.total + ' belge — taslak oluşturulacak ' + s.ready + ' (medya yeniden kullanımı ' + s.reuse_attachments + '), zaten aktarılmış ' + s.applied + ', atlanan ' + s.skipped + ', engelli ' + s.blocked + '.' );
				var table = document.createElement( 'table' );
				table.className = 'widefat striped';
				var head = document.createElement( 'tr' );
				[ 'Belge', 'Tür / No / Sürüm', 'PDF (ad, boyut, içerik özeti)', 'İlgili yeterlilik', 'Kapsam', 'Medya', 'Durum' ].forEach( function ( h ) {
					line( head, h, 'th' );
				} );
				var thead = document.createElement( 'thead' );
				thead.appendChild( head );
				table.appendChild( thead );
				var tbody = document.createElement( 'tbody' );
				data.rows.forEach( function ( r ) {
					var tr = document.createElement( 'tr' );
					line( tr, r.title + ( r.target_id ? ' (#' + r.target_id + ')' : '' ), 'td' );
					line( tr, ( DOC_TYPE_LABELS[ r.document_type ] || r.document_type ) + ( r.document_number ? ' · ' + r.document_number : '' ) + ( r.version ? ' · ' + r.version : '' ), 'td' );
					line( tr, r.file_name + ' · ' + kib( r.file_size ) + ' · ' + r.file_hash + '…', 'td' );
					line( tr, r.qualifications.length ? r.qualifications.map( function ( q ) {
						return '#' + q.id + ' ' + q.title + ' (' + q.status + ')';
					} ).join( '; ' ) : '—', 'td' );
					line( tr, r.scope_note ? r.scope_note + ( r.fee_ids.length ? ' — tarife #' + r.fee_ids.join( ', #' ) : '' ) : 'Tüm tarifeler', 'td' );
					line( tr, r.attachment_action === 'reuse' ? 'mevcut #' + r.attachment_id + ' yeniden kullanılır' : ( r.attachment_action === 'create' ? 'yeni ek' : '—' ), 'td' );
					line( tr, r.status_label + ( r.blocker ? ' (engel)' : '' ), 'td' );
					tbody.appendChild( tr );
				} );
				table.appendChild( tbody );
				box.appendChild( table );
				if ( data.apply_phrase ) {
					lastDocumentPreview = data;
					el( 'mb-document-apply-phrase-hint' ).textContent = data.apply_phrase;
					el( 'mb-document-apply-phrase' ).value = '';
					el( 'mb-document-import-confirm' ).style.display = 'block';
				} else if ( s.blocked > 0 ) {
					show( 'Engelli belge var; aktarım uygulanmaz. Engeli giderip yeniden önizleyin.', 'warning' );
				}
				if ( data.rollback && data.rollback.available ) {
					line( box, 'Geri alınabilir son aktarım: ' + data.rollback.rows.length + ' belge, o zamandan beri değişmiş ' + data.rollback.blocked + '.' );
					if ( data.rollback_phrase ) {
						lastDocumentPreview = lastDocumentPreview || data;
						el( 'mb-document-rollback-phrase-hint' ).textContent = data.rollback_phrase;
						el( 'mb-document-rollback-phrase' ).value = '';
						el( 'mb-document-rollback-confirm' ).style.display = 'block';
					}
				}
			} );
		} );
	}

	var startDocumentApply = el( 'mb-start-document-apply' );
	if ( startDocumentApply ) {
		startDocumentApply.addEventListener( 'click', function () {
			if ( busy || ! lastDocumentPreview || ! lastDocumentPreview.apply_phrase ) {
				return;
			}
			lock( true );
			finish( post( 'apply_document_import', { plan_digest: lastDocumentPreview.plan_digest, confirm_phrase: el( 'mb-document-apply-phrase' ).value } ).then( function ( data ) {
				return groupFinish( data, 'Belgeler taslak olarak aktarıldı.' );
			} ) );
		} );
	}

	var startDocumentRollback = el( 'mb-start-document-rollback' );
	if ( startDocumentRollback ) {
		startDocumentRollback.addEventListener( 'click', function () {
			if ( busy || ! lastDocumentPreview || ! lastDocumentPreview.rollback_phrase ) {
				return;
			}
			lock( true );
			finish( post( 'rollback_document_import', { rollback_digest: lastDocumentPreview.rollback.rollback_digest, confirm_phrase: el( 'mb-document-rollback-phrase' ).value } ).then( function ( data ) {
				return groupFinish( data, 'Son belge aktarımı geri alındı.' );
			} ) );
		} );
	}

	/* ---------------- tarifede olup meslek kaydı olmayan meslekler (2026-12-16) ---------------- */
	var lastOccupationsPreview = null;
	var previewOccupationsBtn = el( 'mb-preview-tariff-occupations' );
	if ( previewOccupationsBtn ) {
		previewOccupationsBtn.addEventListener( 'click', function () {
			if ( busy ) {
				return;
			}
			lock( true );
			post( 'preview_tariff_occupations', {} ).then( function ( data ) {
				lock( false );
				var box = el( 'mb-tariff-occupations-result' );
				clear( box );
				box.style.display = 'block';
				el( 'mb-tariff-occupations-confirm' ).style.display = 'none';
				el( 'mb-tariff-occupations-rollback' ).style.display = 'none';
				lastOccupationsPreview = null;
				if ( ! data || data.ok !== true ) {
					show( message( data && data.error_code ), 'error' );
					return;
				}
				lastOccupationsPreview = data;
				line( box, 'Bağlantısız yayında ücret: ' + data.summary.total + ' — taslak meslek oluşturulacak ' + data.summary.ready + ', atlanan ' + data.summary.skipped + '.' );
				if ( data.rows.length ) {
					var table = document.createElement( 'table' );
					table.className = 'widefat striped';
					var head = document.createElement( 'tr' );
					[ 'Ücret', 'Meslek', 'Seviye', 'Sektör', 'Durum' ].forEach( function ( h ) {
						line( head, h, 'th' );
					} );
					var thead = document.createElement( 'thead' );
					thead.appendChild( head );
					table.appendChild( thead );
					var tbody = document.createElement( 'tbody' );
					data.rows.forEach( function ( r ) {
						var tr = document.createElement( 'tr' );
						line( tr, '#' + r.fee_id, 'td' );
						line( tr, r.name || '—', 'td' );
						line( tr, r.level || '—', 'td' );
						line( tr, r.sector_slug || '—', 'td' );
						line( tr, r.status_label + ( r.existing_id ? ' (#' + r.existing_id + ')' : '' ), 'td' );
						tbody.appendChild( tr );
					} );
					table.appendChild( tbody );
					box.appendChild( table );
				}
				if ( data.apply_phrase ) {
					el( 'mb-occupations-apply-phrase-hint' ).textContent = data.apply_phrase;
					el( 'mb-occupations-apply-phrase' ).value = '';
					el( 'mb-tariff-occupations-confirm' ).style.display = 'block';
				}
				if ( data.rollback.available ) {
					line( box, 'Geri alınabilir son ekleme: ' + data.rollback.rows.length + ' meslek, o zamandan beri değişmiş ' + data.rollback.blocked + '.' );
					if ( data.rollback_phrase ) {
						el( 'mb-occupations-rollback-phrase-hint' ).textContent = data.rollback_phrase;
						el( 'mb-occupations-rollback-phrase' ).value = '';
						el( 'mb-tariff-occupations-rollback' ).style.display = 'block';
					}
				}
			} );
		} );
	}

	var startOccupationsApply = el( 'mb-start-occupations-apply' );
	if ( startOccupationsApply ) {
		startOccupationsApply.addEventListener( 'click', function () {
			if ( busy || ! lastOccupationsPreview || ! lastOccupationsPreview.apply_phrase ) {
				return;
			}
			lock( true );
			finish( post( 'apply_tariff_occupations', { plan_digest: lastOccupationsPreview.plan_digest, confirm_phrase: el( 'mb-occupations-apply-phrase' ).value } ).then( function ( data ) {
				return groupFinish( data, 'Meslekler taslak olarak eklendi.' );
			} ) );
		} );
	}

	var startOccupationsRollback = el( 'mb-start-occupations-rollback' );
	if ( startOccupationsRollback ) {
		startOccupationsRollback.addEventListener( 'click', function () {
			if ( busy || ! lastOccupationsPreview || ! lastOccupationsPreview.rollback_phrase ) {
				return;
			}
			lock( true );
			finish( post( 'rollback_tariff_occupations', { rollback_digest: lastOccupationsPreview.rollback.rollback_digest, confirm_phrase: el( 'mb-occupations-rollback-phrase' ).value } ).then( function ( data ) {
				return groupFinish( data, 'Son meslek ekleme geri alındı.' );
			} ) );
		} );
	}

	/* ---------------- run listesi: devam et / geri alma ---------------- */
	var pendingRollback = null;
	document.addEventListener( 'click', function ( event ) {
		var target = event.target;
		if ( busy || ! target || ! target.classList ) {
			return;
		}
		var row = target.closest ? target.closest( 'tr[data-run-uid]' ) : null;
		if ( ! row ) {
			return;
		}
		var uid = row.getAttribute( 'data-run-uid' );
		if ( target.classList.contains( 'mb-run-continue-apply' ) ) {
			lock( true );
			finish( advanceLoop( 'apply', uid, parseInt( row.getAttribute( 'data-checkpoint' ), 10 ) ) );
		} else if ( target.classList.contains( 'mb-run-continue-rollback' ) ) {
			lock( true );
			finish( advanceLoop( 'rollback', uid, parseInt( row.getAttribute( 'data-rollback-checkpoint' ), 10 ) ) );
		} else if ( target.classList.contains( 'mb-run-preview-rollback' ) ) {
			lock( true );
			post( 'preview_rollback', { run_uid: uid } ).then( function ( data ) {
				lock( false );
				var box = el( 'mb-rollback-result' );
				clear( box );
				box.style.display = 'block';
				el( 'mb-rollback-confirm' ).style.display = 'none';
				pendingRollback = null;
				if ( ! data || ! data.ok ) {
					show( message( data && data.error_code ), 'error' );
					return;
				}
				line( box, 'Geri alınacak bekleyen kayıt: ' + data.items_pending + ' — durum: ' + data.status + '.' );
				line( box, 'Geri alma özeti: ' + data.rollback_digest );
				if ( data.blockers.length ) {
					var ul = document.createElement( 'ul' );
					data.blockers.forEach( function ( b ) {
						line( ul, ( b.source_key || '—' ) + ': ' + b.code, 'li' );
					} );
					box.appendChild( ul );
					show( 'Geri alma engelleri var; hiçbir kayıt geri alınmaz.', 'warning' );
					return;
				}
				pendingRollback = data;
				el( 'mb-rollback-phrase-hint' ).textContent = 'GERI AL ' + data.run_uid.substr( 0, 8 ) + ' ' + data.rollback_digest.substr( 0, 12 );
				el( 'mb-rollback-phrase' ).value = '';
				el( 'mb-rollback-confirm' ).style.display = 'block';
			} );
		}
	} );

	var startRollback = el( 'mb-start-rollback' );
	if ( startRollback ) {
		startRollback.addEventListener( 'click', function () {
			if ( busy || ! pendingRollback ) {
				return;
			}
			lock( true );
			var pending = pendingRollback;
			post( 'start_rollback', { run_uid: pending.run_uid, rollback_digest: pending.rollback_digest, confirm_phrase: el( 'mb-rollback-phrase' ).value } ).then( function ( data ) {
				if ( ! data || ! data.ok ) {
					show( message( data && data.error_code ), 'error' );
					lock( false );
					return;
				}
				progress( data );
				finish( advanceLoop( 'rollback', data.run_uid, data.checkpoint ) );
			} );
		} );
	}
}() );
