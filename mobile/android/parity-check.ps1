$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$android = Join-Path $root 'mobile\android'
$sources = @(
  (Get-Content -LiteralPath (Join-Path $android 'app\src\main\java\com\shengyu\voicestudio\MainActivity.java') -Raw -Encoding UTF8),
  (Get-Content -LiteralPath (Join-Path $android 'app\src\main\java\com\shengyu\voicestudio\AudioNormalizer.java') -Raw -Encoding UTF8),
  (Get-Content -LiteralPath (Join-Path $android 'app\src\main\java\com\shengyu\voicestudio\MobileStore.java') -Raw -Encoding UTF8),
  (Get-Content -LiteralPath (Join-Path $android 'app\src\main\java\com\shengyu\voicestudio\VoiceCatalog.java') -Raw -Encoding UTF8),
  (Get-Content -LiteralPath (Join-Path $android 'app\src\main\java\com\shengyu\voicestudio\WorkspaceArchive.java') -Raw -Encoding UTF8),
  (Get-Content -LiteralPath (Join-Path $android 'app\src\main\java\com\shengyu\voicestudio\WavMerger.java') -Raw -Encoding UTF8),
  (Get-Content -LiteralPath (Join-Path $android 'app\src\main\res\layout\activity_main.xml') -Raw -Encoding UTF8),
  (Get-Content -LiteralPath (Join-Path $android 'app\src\main\res\layout\voice_card.xml') -Raw -Encoding UTF8),
  (Get-Content -LiteralPath (Join-Path $android 'app\src\main\res\layout\history_card.xml') -Raw -Encoding UTF8),
  (Get-Content -LiteralPath (Join-Path $android 'app\src\main\res\values\strings.xml') -Raw -Encoding UTF8),
  (Get-Content -LiteralPath (Join-Path $android 'app\src\main\AndroidManifest.xml') -Raw -Encoding UTF8)
) -join "`n"

$checks = [ordered]@{
  '五个主导航' = 'nav_create.*nav_library.*nav_history.*nav_workspace.*open_settings_button'
  '首次启动 API Key' = 'api_key_input'
  '首次启动 Base URL' = 'base_url_input'
  '系统状态栏与导航栏安全区' = 'app_root.*setDecorFitsSystemWindows.*WindowInsets.Type.systemBars'
  '项目标题编辑与草稿保存' = 'project_title_input.*scheduleProjectSave'
  '多项目切换新建与删除' = 'project_spinner.*project_new_button.*project_delete_button'
  '多段脚本配音与拼接' = 'segments_merge_button.*script_mode_segments.*WavMerger'
  '导演指令预设与清标签' = 'DIRECTOR_PRESETS.*clearInlineTags'
  '进度条与倍速播放器' = 'player_bar_seekbar.*player_bar_speed.*PLAYBACK_SPEEDS'
  '三个创作工作流' = 'mode_preset.*mode_design.*mode_clone'
  '创作台音色搜索' = 'studio_voice_search'
  '创作台来源筛选' = 'studio_origin_filter'
  '创作台语言筛选' = 'studio_language_filter'
  '创作台声线筛选' = 'studio_gender_filter'
  '最近使用筛选' = '最近使用'
  '固定音色试听' = 'preview_voice_button.*previewVoice'
  '试听关闭操作' = 'stop_preview_button.*releasePlayer'
  '导演指令' = 'direction_input'
  '细粒度标签' = '开心.*悲伤.*愤怒.*温柔.*紧张.*轻笑.*大笑.*抽泣.*深呼吸.*叹气.*小声.*提高音量.*语速加快.*停顿片刻.*气声.*沙哑'
  '唱歌标签' = 'singingTagButton'
  '即时试听与停止' = 'instant_preview_button.*stopInstantPreview'
  '流式 PCM16' = 'streamVoiceAudio.*pcm16ToWav'
  '生成文件' = 'generate_button.*generateSelected'
  '最近版本' = 'recent_versions_container.*loadRecentVersions'
  '复制配置' = 'copyGenerationConfiguration'
  'A-B 对比' = 'ab_compare_container.*comparisonIds'
  '设计六字段' = 'design_age_input.*design_gender_input.*design_texture_input.*design_emotion_input.*design_pace_input.*design_role_input'
  '设计效果词警告' = '混响\|回声\|EQ\|压缩'
  '设计试听与保存' = 'preview_design_button.*save_design_button'
  '克隆上传与录音' = 'choose_sample_button.*record_sample_button.*RECORD_AUDIO'
  '克隆文件按钮宽字体单行适配' = 'choose_sample_button.*singleLine="true".*choose_audio'
  '克隆样本静音裁剪与标准化' = 'AudioNormalizer.*normalize.*0\.008.*0\.08'
  '克隆名称备注试听文案授权' = 'clone_name_input.*clone_note_input.*clone_preview_text_input.*consent_check'
  '克隆试听与保存' = 'preview_clone_button.*save_clone_button'
  '音色库六分类' = '全部.*官方精选.*内置设计.*我的设计.*克隆音色.*收藏'
  '音色库收藏试听用于创作删除' = 'favorite_voice_button.*preview_voice_card_button.*use_voice_button.*delete_voice_button'
  '音色名称备注修改' = 'edit_voice_button.*updateVoiceMetadata'
  '克隆原始录音播放' = 'play_sample_button.*play_original_sample'
  '跨页面播放互斥' = 'switchPage.*stopAllPlayback'
  '历史搜索模式来源状态日期' = 'history_search.*history_project_filter.*history_mode_filter.*history_source_filter.*history_status_filter.*history_date_button'
  '历史全选批量动作' = 'history_select_all.*history_bulk_export.*history_bulk_trash.*history_bulk_restore.*history_bulk_purge'
  '历史详情字段' = '精确时间.*音色来源.*音频 / 生成时长.*模型与格式.*完整文本稿.*Token usage'
  '历史详情复制文本与复用音色' = 'copy_script.*use_voice_again'
  '音频下载使用系统保存器' = 'requestDownload.*ACTION_CREATE_DOCUMENT.*EXPORT_AUDIO_REQUEST'
  '七天回收站' = 'TRASH_RETENTION_MS.*expiredTrash'
  '工作区四项统计' = '数据库.*生成音频.*音色样本.*试听缓存'
  'ZIP 全量备份' = 'application/zip.*WorkspaceArchive.*archiveAudioPath.*archiveSamplePath'
  '合并恢复' = '合并恢复.*importZip.*importWebDesktopManifest'
  '四种空间清理' = 'workspace_cleanup_expired.*workspace_cleanup_failed.*workspace_cleanup_previews.*workspace_cleanup_trash'
  '三档界面配色' = 'appearance_auto.*appearance_light.*appearance_dark'
  '四档字号' = 'font_small.*font_standard.*font_large.*font_extra_large'
  '四套主题' = 'theme_iris.*theme_ocean.*theme_forest.*theme_amber'
  '设置页测试连接' = 'settings_test_connection_button.*testMimoConnection'
  '统一保存设置' = 'settings_save_button'
  '替换或清除 API Key' = 'settings_api_key_input.*settings_clear_api'
  '设置 Base URL' = 'settings_api_base'
  'Keystore 加密' = 'AndroidKeyStore.*AES/GCM/NoPadding'
  '首次配置保存后直接进入' = 'saveAndEnterStudio.*onboarding_complete.*showStudio\(true\)'
  '仅 HTTPS' = 'https.*usesCleartextTraffic="false"'
}

$failed = @()
foreach ($item in $checks.GetEnumerator()) {
  if ($sources -notmatch "(?s)$($item.Value)") { $failed += $item.Key }
}
if ($sources -match '关闭窗口') { $failed += 'Android 设置中不得出现关闭窗口' }
if ($failed.Count) {
  $failed | ForEach-Object { Write-Error "一致性检查失败：$_" -ErrorAction Continue }
  exit 1
}
Write-Host "Android 一致性契约检查通过：$($checks.Count + 1) 项"
