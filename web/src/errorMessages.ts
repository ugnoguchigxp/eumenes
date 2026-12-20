import { ApiConnectionError, ApiError } from "../../client/transport";

const messages: Record<string, string> = {
	project_view_changed:
		"表示中の案件または版が変わりました。現在の計画を開いてください。",
	project_target_required:
		"対象の案件を特定できませんでした。画面で選び直してください。",
	project_not_applied:
		"今回の依頼は確定できませんでした。内容を確認して再送してください。",
	project_outcome_unknown:
		"前の送信結果を確認できません。受付結果を再確認してください。",
	project_already_applied:
		"前の依頼は受付済みです。履歴で結果を確認してください。",
	project_attachment_unavailable:
		"案件には画像やファイルを添付できません。下書きは残っています。添付を外してから送信してください。",
	project_changes_stopped:
		"現在、案件の変更を停止しています。相談と照会は引き続き利用できます。",
	project_intent_unavailable:
		"送信先または対象を確認できませんでした。受付状態を確認してください。",
	project_revision_changed:
		"プロジェクトの表示が変わりました。対象の画面を確認してから、もう一度送信してください。",
	on_demand_busy:
		"LARMでほかの処理が実行中です。処理が終了してから、もう一度お試しください。",
	invalid_video_request:
		"動画の説明・タイトル・シードの入力範囲を確認してください。",
	invalid_idempotency_key:
		"依頼IDを確認できませんでした。画面を更新して状態を確認してください。",
	idempotency_conflict:
		"同じ依頼IDに別の送信内容が登録されています。受付状態を確認してください。",
	video_busy:
		"動画の処理が続いています。取消が確定するか処理が終了してからお試しください。",
	video_unavailable: "LARMの動画生成サービスを利用できません。",
	not_configured: "LARMの接続・動画サービスの設定を確認してください。",
	video_storage_full:
		"動画の保存容量が不足しています。不要な保存動画を整理してください。",
	video_not_found: "対象の動画が見つかりません。一覧を更新してください。",
	video_connection_changed:
		"LARMの接続設定が変わりました。元の接続設定で受付状態を確認してください。",
	video_connection_failed: "LARMの動画サービスと通信できませんでした。",
	invalid_video_response: "LARMから返った動画の情報を確認できませんでした。",
	video_acceptance_unconfirmed:
		"動画生成の受付が不明です。同じ依頼で受付状態を確認してください。",
	generation_interrupted:
		"LARMの再起動で動画生成が中断されました。作成するには改めて依頼してください。",
	worker_stop_failed:
		"動画ワーカーの停止を確認できませんでした。LARMで新規処理の受付が制限されています。",

	live_storage_failed:
		"会話を保存できないため、音声会話を停止しました。保存先の問題を解消してから開始してください。",
	live_permission_required:
		"音声会話の設定で、利用とクラウドへの送信を許可してください。",
	live_permission_revoked:
		"音声会話の許可またはAPIキーが変更されたため停止しました。",
	live_credential_missing:
		"音声会話に使用する接続のAPIキーを設定してください。",
	live_connection_invalid:
		"音声会話には有効なOpenAI公式API接続を選んでください。",
	live_model_required: "音声会話のモデルを設定してください。",
	live_conversation_busy:
		"音声会話は既に開始されています。現在の会話を終了してから開始してください。",
	live_session_inactive: "音声会話が終了しました。もう一度開始してください。",
	live_connect_failed:
		"音声会話に接続できません。接続設定・APIキー・モデルの利用権限を確認してください。",
	live_start_timeout: "音声会話の接続が時間内に完了しませんでした。",
	live_provider_error:
		"音声APIがエラーを返しました。設定と利用状況を確認してください。",
	live_model_catalog_failed:
		"モデル一覧を取得できません。接続とAPIキーを確認してください。",
	live_disconnected:
		"音声会話の接続が切れました。受信済みの字幕を保存しました。",
	live_close_unconfirmed:
		"音声会話を停止しました。APIの最終利用量は確認できていません。",
	live_history_changed:
		"会話の訂正・削除を反映するため、音声会話を終了しました。",
	live_process_restarted:
		"前回の音声会話は中断されました。もう一度開始してください。",
	live_stream_backpressure:
		"音声の受信が追いつかないため、会話を停止しました。",
	live_protocol_failed:
		"音声会話を続けられないため停止しました。受信済みの字幕を確認してください。",
	live_legacy_voice_disabled: "音声会話中は通常のASR・TTSを利用できません。",

	invalid_input: "入力内容が正しくありません。",
	request_conflict:
		"同じ操作が別の内容で実行済みです。画面を更新してください。",
	revision_conflict: "別の場所で変更されています。最新の状態を読み込みました。",
	database_writer_queue_full:
		"処理が混み合っています。少し待ってからもう一度お試しください。",
	queue_full: "処理が混み合っています。少し待ってからもう一度お試しください。",
	api_connection_failed:
		"APIに接続できません。バックエンドが起動しているか確認してください。",
	unauthorized: "認証に失敗しました。設定を確認してください。",
	payload_too_large: "送信するデータが大きすぎます。",
	env_ref_not_allowed: "この環境変数は認証情報として使用できません。",
	invalid_env_ref: "この環境変数は認証情報として指定できません。",
	invalid_larm_origin_unconfirmed:
		"LARM の接続先の変更が確認されませんでした。",
	work_busy:
		"専門担当が作業中です。完了を待つか、停止または「会話に戻る」を使ってください。",
	addressee_changed:
		"宛先が変わりました。内容を確認してもう一度送信してください。",
	work_unsaved: "未保存の変更があります。保存するか破棄してください。",
	generation_in_progress: "生成中のため、今は操作できません。",
	save_conflict: "保存作品が別の場所で更新されています。下書きは残っています。",
	composition_in_use:
		"この作品は編集中のため削除できません。保存して会話に戻るか、破棄してから削除してください。",
	target_not_found: "対象が見つかりません。画面を更新してください。",
	undo_limit_reached:
		"元に戻せる変更の上限に達しました。保存すると続けて編集できます。",
	session_ended: "制作は終了しています。",
	session_expired: "制作の期限が切れたため、未保存の案は破棄されました。",
	voice_session_inactive:
		"音声セッションが終了し、発話を送信できませんでした。「音声を開始」を押して、もう一度話してください。",
	voice_sequence_out_of_order:
		"音声の順序が合わなくなりました。もう一度話してください。",
	voice_sequence_invalid:
		"音声の順序が正しくありません。もう一度話してください。",
	voice_audio_capacity:
		"再生待ちの音声が多すぎます。再生が終わってから話してください。",
	stale_voice_generation: "音声セッションが切り替わりました。",
	stale_voice_preview: "試聴の内容が古くなりました。もう一度お試しください。",
	voice_input_stale: "発話の続きが届いたため、文字起こしをまとめ直しています。",
	voice_input_not_ready: "文字起こしがまだ確定していません。",
	voice_input_busy:
		"文字起こしが混み合っています。現在の結果を確認してからマイクを再開してください。",
	voice_input_capacity:
		"文字起こしが長くなりました。マイクを停止して、内容を確認して送信してください。",
	audio_too_large: "音声が長すぎます。短く区切って話してください。",
	audio_empty: "音声が聞き取れませんでした。",
	audio_invalid_wav: "音声データを読み取れませんでした。",
	reasoning_effort_unsupported:
		"今の思考レベルをこのモデルは受け付けません。チャット画面の思考レベルを選び直してください。",
	image_invalid: "画像を読み取れません。破損していない画像を選んでください。",
	artifact_capture_unavailable:
		"画面を撮影できませんでした。再度送信するか、画面の自動添付を外してください。",
	artifact_capture_stale:
		"画面または送信先が変わりました。画像を確認してください。",
	image_format_unsupported:
		"JPG・PNG・BMP・静止WebPのうち接続先が対応する画像を選んでください。",
	image_mime_mismatch:
		"画像の形式とデータが一致しません。保存し直して追加してください。",
	image_not_supported:
		"選択した接続先では画像を送れません。画像入力に対応する接続先を選んでください。",
	image_capability_unknown:
		"選択した接続先の画像対応を確認できません。接続先の対応情報を確認してください。",
	image_context_compacted:
		"接続先で画像を含む入力が再構成されたため、回答を採用できませんでした。",
	image_model_changed:
		"送信中に画像の認識先が変わったため、回答を採用できませんでした。",
	image_history_unsupported:
		"画像を含む履歴をこの接続先へ復元できません。必要な画像を再添付してください。",
	image_reference_unsupported: "画像の送信形式が接続先に対応していません。",
	image_role_unsupported: "画像はユーザーの発言に添付してください。",
	image_detail_unsupported: "画像の詳細指定が接続先に対応していません。",
	image_too_large: "画像が大きすぎます。画像を縮小して再度追加してください。",
	image_count_exceeded:
		"過去の画像を含めた枚数が上限を超えました。画像の少ない会話で送信してください。",
	image_dimensions_exceeded:
		"画像の寸法が上限を超えました。画像を縮小してください。",
	body_too_large:
		"本文・履歴・画像の合計が大きすぎます。画像を減らすか縮小してください。",
	context_budget_exceeded:
		"入力がモデルの上限を超えました。本文や画像を減らしてください。",
	context_window_exceeded:
		"入力がモデルの上限を超えました。本文や画像を減らしてください。",
	chat_token_count_unavailable:
		"入力の容量を確認できなかったため送信を止めました。接続状態を確認してください。",
	chat_input_contract_unavailable:
		"画像入力の接続仕様を確認できなかったため送信を止めました。接続を再確認してください。",
	attachment_not_found: "添付画像が見つかりません。もう一度追加してください。",
	image_content_unavailable:
		"保存画像を取得できませんでした。画像一覧を更新して選び直してください。",
	attachment_source_unavailable:
		"会話の画像を取得できません。画像を除いた要求は送信していません。",
	attachment_capacity:
		"未送信画像の保存容量が上限に達しました。時間をおいてお試しください。",
	output_parameter_unsupported: "応答の長さの指定が接続先に対応していません。",
	output_budget_exceeded: "応答の長さがモデルの上限を超えました。",
	gateway_timeout: "画像の応答が時間切れになりました。",
	larm_unconfigured: "LARMが設定されていません。",
	larm_base_url_unconfigured: "LARMの接続先URLが設定されていません。",
	larm_profile_missing: "LARM の会話用プロファイルを選択してください。",
	larm_control_401: "LARM が認証を受け付けませんでした。",
	larm_control_403: "LARM の接続確認に必要な権限がありません。",
	larm_catalog_invalid: "LARM のプロファイル情報を確認できませんでした。",
	larm_catalog_provider_missing:
		"選択した LARM プロファイルで会話用モデルを利用できません。",
	larm_connection_failed: "LARM との通信に失敗しました。",
	larm_provider_host_mismatch:
		"LARMが示した接続先が許可されていないため中止しました。",
	permission_revoked: "接続の権限が取り消されました。",
	memory_stale:
		"回答に使った情報の有効性を確認できず、回答を保存できませんでした。",
	timeout: "応答がタイムアウトしました。",
	replay_failed: "読み上げに失敗しました。",
	backend_restarted: "サーバーが再起動しました。",
	voice_failed: "音声処理に失敗しました。",
	sample_failed: "サンプルの再生に失敗しました。",
	mic_lost: "マイクが切断されました。音声を再開してください。",
	saved_device_missing:
		"保存されたマイクが見つからないため、既定のマイクを使用します。",
	audio_context_lost: "音声出力が停止しました。音声を再開してください。",
	audio_output_lost: "音声出力の機器が見つかりません。音声を再開してください。",
	audio_worklet_unavailable: "このブラウザでは録音を開始できません。",
	voice_detector_unavailable:
		"音声検出に失敗しました。「音声を開始」を押して、もう一度お試しください。",
};

const connectionStates: Record<string, string> = {
	connecting: "接続中",
	ready: "接続済み",
	reachable: "疎通確認済み",
	failed: "接続失敗",
	disconnected: "切断",
	degraded: "一部制限",
	unconfigured: "未設定",
	idle: "待機中",
};

const domExceptionMessages: Record<string, string> = {
	NotAllowedError:
		"マイクの使用が許可されていません。ブラウザの設定を確認してください。",
	NotFoundError: "マイクが見つかりません。",
	NotReadableError: "マイクを他のアプリが使用中です。",
	OverconstrainedError: "選択したマイクが使えません。",
	AbortError: "操作が中断されました。",
};

const SNAKE_CASE_CODE = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/;
/** Only machine codes are shown; English exception text never reaches the UI. */
const unknownError = (text: string) =>
	SNAKE_CASE_CODE.test(text)
		? `エラーが発生しました(コード: ${text})`
		: "エラーが発生しました。";

const code = (value: string) => value.replace(/^(?:\w*Error:\s*)/, "").trim();

/** A diagnostic may contain the reason code, never free-form error or provider text. */
export function diagnosticErrorCode(error: unknown): string | undefined {
	const text = code(
		error instanceof Error
			? error.message
			: typeof error === "string"
				? error
				: "",
	);
	if (
		Object.hasOwn(messages, text) ||
		(text.length <= 100 && SNAKE_CASE_CODE.test(text))
	)
		return text;
}

/** Maps any thrown value to a Japanese sentence; raw codes never reach the UI alone. */
export function describeError(e: unknown): string {
	if (e instanceof Error || e instanceof DOMException) {
		const byName = domExceptionMessages[e.name];
		if (byName && !(e instanceof ApiError)) return byName;
	}
	if (e instanceof ApiConnectionError) return messages.api_connection_failed!;
	if (e instanceof ApiError) {
		const known = messages[e.message];
		if (known) return known;
		if (e.status === 401 || e.status === 403) return messages.unauthorized!;
		if (e.status === 413) return messages.payload_too_large!;
		return unknownError(e.message);
	}
	const raw = e instanceof Error ? e.message : typeof e === "string" ? e : "";
	const text = code(raw);
	const known = messages[text];
	if (known) return known;
	return unknownError(text);
}

export const describeConnectionState = (state: string) =>
	connectionStates[state] ?? "状態を確認中";
