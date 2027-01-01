package com.shengyu.voicestudio;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.media.MediaPlayer;
import android.media.MediaMetadataRetriever;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioTrack;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.content.pm.PackageManager;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.text.InputType;
import android.text.TextWatcher;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.ProgressBar;
import android.widget.RadioGroup;
import android.widget.SeekBar;
import android.widget.Spinner;
import android.widget.TextView;
import android.widget.Toast;
import android.widget.ScrollView;
import android.widget.LinearLayout;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.WeakHashMap;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

public class MainActivity extends Activity {
    private static final int PICK_AUDIO_REQUEST = 42;
    private static final int EXPORT_BACKUP_REQUEST = 43;
    private static final int IMPORT_BACKUP_REQUEST = 44;
    private static final int RECORD_AUDIO_REQUEST = 45;
    private static final int EXPORT_AUDIO_REQUEST = 46;
    private static final int EXPORT_SUBTITLES_REQUEST = 48;
    private byte[] pendingSubtitles;
    private static final int EXPORT_SELECTED_ZIP_REQUEST = 47;
    private static final String DEFAULT_BASE = "https://api.xiaomimimo.com/v1";
    private static final int MAX_CLONE_BASE64_BYTES = 10 * 1024 * 1024;
    private static final float[] PLAYBACK_SPEEDS = {1.0f, 1.25f, 1.5f, 2.0f, 0.75f};
    private static final String[][] DIRECTOR_PRESETS = {
        {"深夜电台", "温暖、松弛，像在傍晚的电台里与一位老朋友说话；语速稍慢，句尾自然收住。"},
        {"活力短视频", "节奏明快、有感染力，吐字清晰干脆，开头略微上扬吸引注意力。"},
        {"纪录片旁白", "沉稳克制、留白充分，语气客观可信，像在娓娓道来一段真实故事。"},
        {"温柔有声书", "柔和亲切，情绪随文本自然起伏，在句号和转折处轻微停顿。"},
        {"冷静科普", "理性清晰、逻辑感强，重音落在关键概念上，语速均匀稳定。"},
        {"轻松对话", "像朋友面对面聊天一样自然随性，带一点轻快笑意和口语节奏。"},
    };
    private static final int[] PAUSE_OPTIONS = {0, 200, 300, 500, 800, 1200};

    private static final class ScriptSegment {
        String role = "", error = "";
        String id = "", voiceAssetId = "", direction = "", text = "", generationId = "", audioUri = "";
        int pauseMs = 300;
    }

    private final ExecutorService executor = Executors.newFixedThreadPool(3);
    private final Object streamLock = new Object();
    private final java.util.concurrent.atomic.AtomicLong streamSessionId = new java.util.concurrent.atomic.AtomicLong(0);
    private volatile boolean activityDestroyed;
    private SecurePreferences securePreferences;
    private MobileStore mobileStore;
    private EditText apiKeyInput;
    private EditText baseUrlInput;
    private EditText textInput;
    private EditText projectTitleInput;
    private EditText directionInput;
    private EditText descriptionInput;
    private Spinner voiceSpinner;
    private EditText studioVoiceSearch;
    private Spinner studioOriginFilter;
    private Spinner studioLanguageFilter;
    private Spinner studioGenderFilter;
    private TextView selectedVoiceMeta;
    private Button previewVoiceButton;
    private EditText designAgeInput, designGenderInput, designTextureInput, designEmotionInput, designPaceInput, designRoleInput;
    private TextView designWarning;
    private Button previewDesignButton, saveDesignButton;
    private EditText cloneNameInput, cloneNoteInput, clonePreviewTextInput;
    private Button recordSampleButton, previewCloneButton, saveCloneButton, instantPreviewButton;
    private View speechLabel, tagsCard, outputResultPanel, currentResultCard, recentVersionsCard;
    private TextView creatorEyebrow, creatorTitle, creatorDescription;
    private LinearLayout recentVersionsContainer, abCompareContainer;
    private TextView recentVersionsEmpty;
    private Button singingTagButton;
    private Spinner formatSpinner;
    private RadioGroup modeGroup;
    private View presetControls;
    private View designControls;
    private View cloneControls;
    private View directionLabel;
    private CheckBox consentCheck;
    private TextView sampleName;
    private TextView statusText;
    private TextView resultTitle;
    private TextView resultMeta;
    private TextView healthStatus;
    private ProgressBar progressBar;
    private Button generateButton;
    private Button playButton;
    private Button shareButton;
    private Button stopPreviewButton;
    private Button saveTestButton;
    private Button clearKeyButton;
    private View setupScreen;
    private View studioScreen;
    private View setupBackButton;
    private TextView setupStatusText;
    private ProgressBar setupProgressBar;
    private ScrollView studioScroll;
    private Uri cloneSampleUri;
    private Uri currentAudioUri;
    private String currentAudioFormat = "wav";
    private boolean pauseSpinnerInitialized;
    private boolean updatingPauseSpinner;
    private Uri pendingDownloadUri;
    private String pendingDownloadFormat="wav";
    private MediaPlayer player;
    private boolean playerPrepared;
    private volatile HttpURLConnection activeStreamConnection;
    private volatile AudioTrack streamTrack;
    private volatile boolean streamingActive;
    private WavRecorder wavRecorder;
    private List<VoiceCatalog.VoiceOption> allVoiceOptions = new ArrayList<>();
    private List<VoiceCatalog.VoiceOption> filteredVoiceOptions = new ArrayList<>();
    private VoiceCatalog.VoiceOption selectedVoiceOption;
    private List<MobileStore.Project> allProjects = new ArrayList<>();
    private MobileStore.Project currentProject;
    private boolean updatingProjectSpinner;
    private Spinner projectSpinner;
    private Button projectNewButton, projectDeleteButton;
    private RadioGroup scriptModeGroup;
    private View segmentsPanel, directorPresetsScroll;
    private LinearLayout segmentsContainer, directorPresetsContainer;
    private TextView segmentsEmpty;
    private Spinner segmentsPauseSpinner;
    private Button segmentsSplitButton, segmentsAddButton, segmentsGenerateAllButton, segmentsMergeButton;
    private Button segmentsImportButton, segmentsExportScriptButton, segmentsRetryButton;
    private LinearLayout segmentsCastContainer;
    private EditText designTagsInput, cloneTagsInput;
    private LinearLayout designTagsPresets, cloneTagsPresets;
    private TextView soundstageSubtitle;
    private TextView segmentsStatus;
    private boolean segmentTaskActive, segmentBatchActive, stopSegmentBatch, applyingProject;
    private final List<ScriptSegment> scriptSegments = new ArrayList<>();
    private final Set<String> expandedSegmentIds = new LinkedHashSet<>();
    private int defaultSegmentPauseMs = 300;
    private static final String[] VOICE_TAG_PRESETS = {"温柔", "叙事", "沉稳", "活泼", "治愈", "清甜", "电台", "有声书", "短视频", "科普", "广告", "磁性"};
    private static final String SAMPLE_STRUCTURED_SCRIPT =
        "---\n"
        + "pause: 300\n"
        + "voices:\n"
        + "  旁白:\n"
        + "    voice: 冰糖\n"
        + "    direction: 温暖、松弛，语速稍慢\n"
        + "  旅人:\n"
        + "    voice: 白桦\n"
        + "    direction: 沉稳低沉，略带风尘感\n"
        + "  小女孩:\n"
        + "    voice: 茉莉\n"
        + "    direction: 清脆好奇，带一点天真\n"
        + "---\n\n"
        + "旁白：傍晚的海风从窗外吹进来，带着一点潮湿的咸味。[停顿片刻]\n"
        + "旅人：你听，码头的渡轮刚刚靠岸，最后一班船比平时晚了五分钟。\n"
        + "小女孩（压低声音、带点神秘感）：[轻笑] 那我们快跑过去吧，不然灯塔就要熄灯啦。\n"
        + "旁白：街角的灯一盏盏亮起，今天的故事，就从这座小岛开始。";
    private View playerBar;
    private Button playerBarPlayPause, playerBarSpeed, playerBarClose;
    private SeekBar playerBarSeekbar;
    private TextView playerBarTime;
    private int playbackSpeedIndex = 0;
    private boolean seekingPlayerBar;
    private final Set<String> comparisonIds = new LinkedHashSet<>();
    private final Handler handler = new Handler(Looper.getMainLooper());
    private Runnable pendingProjectSave;
    private String pendingFontSize="standard",pendingTheme="iris",pendingAppearance="auto";
    private boolean updatingSettingsControls;
    private boolean voiceSpinnerInitialized;

    // 新增页面视图
    private ScrollView libraryScroll;
    private LinearLayout presetVoicesContainer;
    private EditText librarySearch;
    private Spinner libraryFilter;
    private ScrollView historyScroll;
    private LinearLayout historyContainer;
    private TextView historyEmptyText;
    private TextView historyPageTitle,historyPageDescription;
    private EditText historySearch;
    private RadioGroup historyViewGroup;
    private Spinner historyProjectFilter,historyModeFilter,historySourceFilter,historyStatusFilter;
    private Button historyDateButton,historyClearDateButton,historyBulkExport,historyBulkTrash,historyBulkRestore,historyBulkPurge;
    private List<MobileStore.Project> historyProjectsList = new ArrayList<>();
    private List<MobileStore.Generation> pendingBulkExportItems = new ArrayList<>();
    private CheckBox historySelectAll;
    private TextView historySelectedCount;
    private long historyDateFrom,historyDateTo;
    private final Set<String> selectedHistoryIds=new LinkedHashSet<>();
    private boolean updatingHistorySelection;
    private ScrollView workspaceScroll;
    private TextView workspaceStatsText;
    private TextView workspaceLastBackup;
    private Button openWorkspaceButton;
    private ScrollView settingsScroll;
    private RadioGroup appearanceGroup;
    private RadioGroup fontSizeGroup;
    private RadioGroup themeGroup;
    private TextView settingsApiStatus;
    private Button settingsTestConnectionButton;
    private TextView settingsConnectionProbe;
    private EditText settingsApiBase;
    private EditText settingsApiKeyInput;
    private CheckBox settingsClearApi;
    private TextView textCounter;
    private LinearLayout tagsContainer;
    private Button settingsResetButton;
    private Button settingsSaveButton;
    private volatile boolean appInForeground = true;

    // 页面切换
    private View currentPage;
    private Button currentNavButton;
    private final Map<TextView, Float> baseTextSizes = new WeakHashMap<>();
    private final Map<TextView,Integer> baseTextColors=new WeakHashMap<>();
    private final Map<View,Integer> baseBackgroundTints=new WeakHashMap<>();

    // 页面状态保存
    private int studioScrollY = 0;
    private int libraryScrollY = 0;
    private int historyScrollY = 0;
    private int workspaceScrollY = 0;
    private int settingsScrollY = 0;
    private String librarySearchText = "";
    private int libraryFilterPosition = 0;
    private String historySearchText = "";
    private int historyViewGroupId = -1;
    private int historyModeFilterPosition = 0;
    private int historySourceFilterPosition = 0;
    private int historyStatusFilterPosition = 0;

    @Override
    protected void attachBaseContext(android.content.Context newBase) {
        SharedPreferences prefs = newBase.getSharedPreferences("shengyu_settings", MODE_PRIVATE);
        String appearance = prefs.getString("appearance", "auto");
        if ("dark".equals(appearance) || "light".equals(appearance)) {
            android.content.res.Configuration config = new android.content.res.Configuration(newBase.getResources().getConfiguration());
            int nightBit = "dark".equals(appearance)
                ? android.content.res.Configuration.UI_MODE_NIGHT_YES
                : android.content.res.Configuration.UI_MODE_NIGHT_NO;
            config.uiMode = (config.uiMode & ~android.content.res.Configuration.UI_MODE_NIGHT_MASK) | nightBit;
            super.attachBaseContext(newBase.createConfigurationContext(config));
            return;
        }
        super.attachBaseContext(newBase);
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);
        applySystemBarInsets();
        securePreferences = new SecurePreferences(getSharedPreferences("shengyu_secure", MODE_PRIVATE));
        mobileStore = MobileStore.getInstance(this);
        pendingFontSize=getPreferencesStore().getString("font_size","standard");
        pendingTheme=getPreferencesStore().getString("theme","iris");
        pendingAppearance=getPreferencesStore().getString("appearance","auto");
        bindViews();
        configureControls();
        loadSettings();
        if (getPreferencesStore().getBoolean("reopen_settings_page", false)) {
            getPreferencesStore().edit().remove("reopen_settings_page").apply();
            if (studioScreen.getVisibility() == View.VISIBLE) {
                switchPage(settingsScroll, (Button) findViewById(R.id.open_settings_button));
                loadSettingsPage();
            }
        }
    }

    private void applySystemBarInsets() {
        boolean dark = isDarkMode();
        getWindow().setStatusBarColor(android.graphics.Color.TRANSPARENT);
        getWindow().setNavigationBarColor(getColor(R.color.surface));
        View root=findViewById(R.id.app_root);
        if(android.os.Build.VERSION.SDK_INT>=30){
            getWindow().setDecorFitsSystemWindows(false);
            if(android.os.Build.VERSION.SDK_INT>=35)getWindow().setNavigationBarContrastEnforced(false);
            android.view.WindowInsetsController insetsController = getWindow().getInsetsController();
            if (insetsController != null) {
                insetsController.setSystemBarsAppearance(dark?0:android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS|android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS,android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS|android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS);
            }
            root.setOnApplyWindowInsetsListener((view,insets)->{android.graphics.Insets bars=insets.getInsets(android.view.WindowInsets.Type.systemBars());android.graphics.Insets ime=insets.getInsets(android.view.WindowInsets.Type.ime());view.setPadding(bars.left,bars.top,bars.right,Math.max(bars.bottom,ime.bottom));return insets;});
        }else{
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE|View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN|View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION|(dark?0:View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR));
            root.setOnApplyWindowInsetsListener((view,insets)->{view.setPadding(insets.getSystemWindowInsetLeft(),insets.getSystemWindowInsetTop(),insets.getSystemWindowInsetRight(),insets.getSystemWindowInsetBottom());return insets;});
        }
        root.requestApplyInsets();
    }

    private boolean isDarkMode(){
        return (getResources().getConfiguration().uiMode & android.content.res.Configuration.UI_MODE_NIGHT_MASK)==android.content.res.Configuration.UI_MODE_NIGHT_YES;
    }

    // manifest 声明了 configChanges=uiMode，系统深浅色切换时 Activity 不重建，
    // 需要清掉缓存的浅色基准并重新应用外观。
    @Override
    public void onConfigurationChanged(android.content.res.Configuration newConfig){
        super.onConfigurationChanged(newConfig);
        baseTextSizes.clear();baseTextColors.clear();baseBackgroundTints.clear();
        applySystemBarInsets();
        applyAppearance();
        if(currentPage==libraryScroll)loadLibraryPage();
    }

    private void bindViews() {
        apiKeyInput = findViewById(R.id.api_key_input);
        baseUrlInput = findViewById(R.id.base_url_input);
        textInput = findViewById(R.id.text_input);
        projectTitleInput = findViewById(R.id.project_title_input);
        projectSpinner = findViewById(R.id.project_spinner);
        projectNewButton = findViewById(R.id.project_new_button);
        projectDeleteButton = findViewById(R.id.project_delete_button);
        scriptModeGroup = findViewById(R.id.script_mode_group);
        segmentsPanel = findViewById(R.id.segments_panel);
        segmentsContainer = findViewById(R.id.segments_container);
        segmentsEmpty = findViewById(R.id.segments_empty);
        segmentsPauseSpinner = findViewById(R.id.segments_pause_spinner);
        segmentsSplitButton = findViewById(R.id.segments_split_button);
        segmentsAddButton = findViewById(R.id.segments_add_button);
        segmentsGenerateAllButton = findViewById(R.id.segments_generate_all_button);
        segmentsMergeButton = findViewById(R.id.segments_merge_button);
        segmentsImportButton = findViewById(R.id.segments_import_button);
        segmentsExportScriptButton = findViewById(R.id.segments_export_script_button);
        segmentsCastContainer = findViewById(R.id.segments_cast_container);
        segmentsRetryButton = findViewById(R.id.segments_retry_button);
        segmentsStatus = findViewById(R.id.segments_status);
        soundstageSubtitle = findViewById(R.id.soundstage_subtitle);
        directorPresetsScroll = findViewById(R.id.director_presets_scroll);
        directorPresetsContainer = findViewById(R.id.director_presets_container);
        playerBar = findViewById(R.id.player_bar);
        playerBarPlayPause = findViewById(R.id.player_bar_play_pause);
        playerBarSeekbar = findViewById(R.id.player_bar_seekbar);
        playerBarTime = findViewById(R.id.player_bar_time);
        playerBarSpeed = findViewById(R.id.player_bar_speed);
        playerBarClose = findViewById(R.id.player_bar_close);
        directionInput = findViewById(R.id.direction_input);
        descriptionInput = findViewById(R.id.description_input);
        voiceSpinner = findViewById(R.id.voice_spinner);
        studioVoiceSearch = findViewById(R.id.studio_voice_search);
        studioOriginFilter = findViewById(R.id.studio_origin_filter);
        studioLanguageFilter = findViewById(R.id.studio_language_filter);
        studioGenderFilter = findViewById(R.id.studio_gender_filter);
        selectedVoiceMeta = findViewById(R.id.selected_voice_meta);
        previewVoiceButton = findViewById(R.id.preview_voice_button);
        designAgeInput=findViewById(R.id.design_age_input); designGenderInput=findViewById(R.id.design_gender_input);
        designTextureInput=findViewById(R.id.design_texture_input); designEmotionInput=findViewById(R.id.design_emotion_input);
        designPaceInput=findViewById(R.id.design_pace_input); designRoleInput=findViewById(R.id.design_role_input);
        designWarning=findViewById(R.id.design_warning); previewDesignButton=findViewById(R.id.preview_design_button); saveDesignButton=findViewById(R.id.save_design_button);
        designTagsInput=findViewById(R.id.design_tags_input); designTagsPresets=findViewById(R.id.design_tags_presets);
        cloneNameInput=findViewById(R.id.clone_name_input); cloneNoteInput=findViewById(R.id.clone_note_input); clonePreviewTextInput=findViewById(R.id.clone_preview_text_input);
        cloneTagsInput=findViewById(R.id.clone_tags_input); cloneTagsPresets=findViewById(R.id.clone_tags_presets);
        recordSampleButton=findViewById(R.id.record_sample_button); previewCloneButton=findViewById(R.id.preview_clone_button); saveCloneButton=findViewById(R.id.save_clone_button);
        instantPreviewButton=findViewById(R.id.instant_preview_button);
        speechLabel=findViewById(R.id.speech_label); tagsCard=findViewById(R.id.tags_card); outputResultPanel=findViewById(R.id.output_result_panel);
        currentResultCard=findViewById(R.id.current_result_card); recentVersionsCard=findViewById(R.id.recent_versions_card);
        creatorEyebrow=findViewById(R.id.creator_eyebrow); creatorTitle=findViewById(R.id.creator_title);creatorDescription=findViewById(R.id.creator_description);
        recentVersionsContainer=findViewById(R.id.recent_versions_container); recentVersionsEmpty=findViewById(R.id.recent_versions_empty); abCompareContainer=findViewById(R.id.ab_compare_container);
        formatSpinner = findViewById(R.id.format_spinner);
        modeGroup = findViewById(R.id.mode_group);
        presetControls = findViewById(R.id.preset_controls);
        designControls = findViewById(R.id.design_controls);
        cloneControls = findViewById(R.id.clone_controls);
        directionLabel = findViewById(R.id.direction_label);
        consentCheck = findViewById(R.id.consent_check);
        sampleName = findViewById(R.id.sample_name);
        statusText = findViewById(R.id.status_text);
        resultTitle = findViewById(R.id.result_title);
        resultMeta = findViewById(R.id.result_meta);
        healthStatus=findViewById(R.id.health_status);
        progressBar = findViewById(R.id.progress_bar);
        generateButton = findViewById(R.id.generate_button);
        playButton = findViewById(R.id.play_button);
        shareButton = findViewById(R.id.share_button);
        stopPreviewButton = findViewById(R.id.stop_preview_button);
        saveTestButton = findViewById(R.id.save_test_button);
        clearKeyButton=findViewById(R.id.clear_key_button);
        setupScreen = findViewById(R.id.setup_screen);
        studioScreen = findViewById(R.id.studio_screen);
        setupBackButton = findViewById(R.id.setup_back_button);
        setupStatusText = findViewById(R.id.setup_status_text);
        setupProgressBar = findViewById(R.id.setup_progress_bar);
        studioScroll = findViewById(R.id.studio_scroll);

        // 绑定新页面视图
        libraryScroll = findViewById(R.id.library_scroll);
        presetVoicesContainer = findViewById(R.id.preset_voices_container);
        librarySearch = findViewById(R.id.library_search);
        libraryFilter = findViewById(R.id.library_filter);
        historyScroll = findViewById(R.id.history_scroll);
        historyContainer = findViewById(R.id.history_container);
        historyEmptyText = findViewById(R.id.history_empty);
        historyPageTitle=findViewById(R.id.history_page_title);historyPageDescription=findViewById(R.id.history_page_description);
        historySearch = findViewById(R.id.history_search);
        historyViewGroup = findViewById(R.id.history_view_group);
        historyProjectFilter=findViewById(R.id.history_project_filter);
        historyModeFilter=findViewById(R.id.history_mode_filter);historySourceFilter=findViewById(R.id.history_source_filter);historyStatusFilter=findViewById(R.id.history_status_filter);
        historyDateButton=findViewById(R.id.history_date_button);historyClearDateButton=findViewById(R.id.history_clear_date_button);historyBulkExport=findViewById(R.id.history_bulk_export);historyBulkTrash=findViewById(R.id.history_bulk_trash);historyBulkRestore=findViewById(R.id.history_bulk_restore);historyBulkPurge=findViewById(R.id.history_bulk_purge);
        historySelectAll=findViewById(R.id.history_select_all);historySelectedCount=findViewById(R.id.history_selected_count);
        workspaceScroll = findViewById(R.id.workspace_scroll);
        workspaceStatsText = findViewById(R.id.workspace_stats);
        workspaceLastBackup=findViewById(R.id.workspace_last_backup);
        openWorkspaceButton = findViewById(R.id.open_workspace_button);
        settingsScroll = findViewById(R.id.settings_scroll);
        appearanceGroup = findViewById(R.id.appearance_group);
        fontSizeGroup = findViewById(R.id.font_size_group);
        themeGroup = findViewById(R.id.theme_group);
        settingsApiStatus = findViewById(R.id.settings_api_status);
        settingsTestConnectionButton = findViewById(R.id.settings_test_connection_button);
        settingsConnectionProbe = findViewById(R.id.settings_connection_probe);
        settingsApiBase = findViewById(R.id.settings_api_base);
        settingsApiKeyInput = findViewById(R.id.settings_api_key_input);
        settingsClearApi=findViewById(R.id.settings_clear_api);
        textCounter = findViewById(R.id.text_counter);
        tagsContainer = findViewById(R.id.tags_container);
        settingsResetButton = findViewById(R.id.settings_reset_button);
        settingsSaveButton = findViewById(R.id.settings_save_button);
    }

    private void configureControls() {
        formatSpinner.setAdapter(new ArrayAdapter<>(this, android.R.layout.simple_spinner_dropdown_item, new String[]{"WAV · 无损", "MP3 · 轻量"}));
        libraryFilter.setAdapter(new ArrayAdapter<>(this, android.R.layout.simple_spinner_dropdown_item,
            new String[]{"全部", "官方精选", "内置设计", "我的设计", "克隆音色", "收藏"}));
        studioOriginFilter.setAdapter(new ArrayAdapter<>(this,android.R.layout.simple_spinner_dropdown_item,new String[]{"全部来源","官方预置","内置设计","我的音色","最近使用"}));
        studioLanguageFilter.setAdapter(new ArrayAdapter<>(this,android.R.layout.simple_spinner_dropdown_item,new String[]{"全部语言","中文","English"}));
        studioGenderFilter.setAdapter(new ArrayAdapter<>(this,android.R.layout.simple_spinner_dropdown_item,new String[]{"全部声线","女声","男声","中性"}));
        modeGroup.setOnCheckedChangeListener((group, checkedId) -> {updateMode(checkedId);int primary=themePrimaryColor();styleModeTabs(primary,themeSoftColor(primary));});
        findViewById(R.id.setup_open_mimo_console).setOnClickListener(view -> openMimoConsole());
        findViewById(R.id.settings_open_mimo_console).setOnClickListener(view -> openMimoConsole());
        View checkUpdateBtn = findViewById(R.id.settings_check_update_button);
        if (checkUpdateBtn != null) checkUpdateBtn.setOnClickListener(view -> checkAndroidUpdates());
        healthStatus.setOnClickListener(view -> {
            if (hasSavedApiKey()) checkMimoHealth();
            else openMimoConsole();
        });
        saveTestButton.setOnClickListener(view -> saveAndEnterStudio());
        clearKeyButton.setOnClickListener(view -> clearApiKey());
        
        // 导航按钮点击事件
        Button navCreate = findViewById(R.id.nav_create);
        Button navLibrary = findViewById(R.id.nav_library);
        Button navHistory = findViewById(R.id.nav_history);
        Button navWorkspace = findViewById(R.id.nav_workspace);
        Button navSettings = findViewById(R.id.open_settings_button);
        
        navCreate.setOnClickListener(view -> switchPage(studioScroll, navCreate));
        navLibrary.setOnClickListener(view -> {
            switchPage(libraryScroll, navLibrary);
            loadLibraryPage();
        });
        navHistory.setOnClickListener(view -> {
            switchPage(historyScroll, navHistory);
            loadHistoryPage();
        });
        navWorkspace.setOnClickListener(view -> {
            switchPage(workspaceScroll, navWorkspace);
            loadWorkspacePage();
        });
        navSettings.setOnClickListener(view -> {
            switchPage(settingsScroll, navSettings);
            loadSettingsPage();
        });
        
        // 初始化当前页面
        currentPage = studioScroll;
        currentNavButton = navCreate;
        
        setupBackButton.setOnClickListener(view -> showStudio(true));
        findViewById(R.id.choose_sample_button).setOnClickListener(view -> chooseCloneSample());
        recordSampleButton.setOnClickListener(view -> toggleRecording());
        recordSampleButton.setOnLongClickListener(view -> {cancelRecording();return true;});
        generateButton.setOnClickListener(view -> generateSelected(false));
        instantPreviewButton.setOnClickListener(view -> {if(streamingActive)stopInstantPreview();else generateSelected(true);});
        previewVoiceButton.setOnClickListener(view -> previewSelectedVoice());
        stopPreviewButton.setOnClickListener(view -> releasePlayer());
        previewDesignButton.setOnClickListener(view -> previewDesign());
        saveDesignButton.setOnClickListener(view -> saveDesignVoice());
        previewCloneButton.setOnClickListener(view -> previewClone());
        saveCloneButton.setOnClickListener(view -> saveCloneVoice());
        playButton.setOnClickListener(view -> togglePlayback());
        shareButton.setOnClickListener(view -> {if(currentAudioUri!=null)requestDownload(currentAudioUri,currentAudioFormat,null);});
        
        // 设置页面按钮
        openWorkspaceButton.setOnClickListener(view -> openWorkspaceFolder());
        findViewById(R.id.workspace_export_button).setOnClickListener(view -> exportWorkspace());
        findViewById(R.id.workspace_import_button).setOnClickListener(view -> importWorkspace());
        findViewById(R.id.workspace_cleanup_expired).setOnClickListener(view -> cleanupWorkspace("expired"));
        findViewById(R.id.workspace_cleanup_failed).setOnClickListener(view -> cleanupWorkspace("failed"));
        findViewById(R.id.workspace_cleanup_previews).setOnClickListener(view -> cleanupWorkspace("previews"));
        findViewById(R.id.workspace_cleanup_trash).setOnClickListener(view -> cleanupWorkspace("trash"));

        libraryFilter.setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener() {
            @Override public void onItemSelected(android.widget.AdapterView<?> parent, View view, int position, long id) { loadLibraryPage(); }
            @Override public void onNothingSelected(android.widget.AdapterView<?> parent) { }
        });
        librarySearch.addTextChangedListener(simpleWatcher(this::loadLibraryPage));
        historySearch.addTextChangedListener(simpleWatcher(this::loadHistoryPage));
        historyViewGroup.setOnCheckedChangeListener((group, checkedId) -> {selectedHistoryIds.clear();loadHistoryPage();});
        historyModeFilter.setAdapter(new ArrayAdapter<>(this,android.R.layout.simple_spinner_dropdown_item,new String[]{"全部模式","官方预置","设计音色","克隆音色"}));
        historySourceFilter.setAdapter(new ArrayAdapter<>(this,android.R.layout.simple_spinner_dropdown_item,new String[]{"全部来源","官方","内置","我的音色"}));
        historyStatusFilter.setAdapter(new ArrayAdapter<>(this,android.R.layout.simple_spinner_dropdown_item,new String[]{"全部状态","已完成","失败","生成中"}));
        android.widget.AdapterView.OnItemSelectedListener historyFilterListener=new android.widget.AdapterView.OnItemSelectedListener(){@Override public void onItemSelected(android.widget.AdapterView<?> parent,View view,int position,long id){selectedHistoryIds.clear();loadHistoryPage();}@Override public void onNothingSelected(android.widget.AdapterView<?> parent){}};
        historyModeFilter.setOnItemSelectedListener(historyFilterListener);historySourceFilter.setOnItemSelectedListener(historyFilterListener);historyStatusFilter.setOnItemSelectedListener(historyFilterListener);
        historyProjectFilter.setOnItemSelectedListener(historyFilterListener);
        historyDateButton.setOnClickListener(view->chooseHistoryDate());
        historyClearDateButton.setOnClickListener(view->{historyDateFrom=0;historyDateTo=0;historyDateButton.setText(R.string.history_all_dates);historyClearDateButton.setVisibility(View.GONE);selectedHistoryIds.clear();loadHistoryPage();});
        historySelectAll.setOnCheckedChangeListener((button,checked)->{if(updatingHistorySelection)return;selectedHistoryIds.clear();if(checked)for(MobileStore.Generation item:filteredHistory())selectedHistoryIds.add(item.id);loadHistoryPage();});
        historyBulkExport.setOnClickListener(view->exportSelectedHistoryZip());
        historyBulkTrash.setOnClickListener(view->bulkHistoryAction("trash"));historyBulkRestore.setOnClickListener(view->bulkHistoryAction("restore"));historyBulkPurge.setOnClickListener(view->bulkHistoryAction("purge"));

        // 多项目管理与单段/多段模式
        projectSpinner.setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener(){
            @Override public void onItemSelected(android.widget.AdapterView<?> parent,View view,int position,long id){
                if(updatingProjectSpinner||position<0||position>=allProjects.size())return;
                MobileStore.Project target=allProjects.get(position);
                if(currentProject==null||!target.id.equals(currentProject.id))switchToProject(target);
            }
            @Override public void onNothingSelected(android.widget.AdapterView<?> parent){}
        });
        projectNewButton.setOnClickListener(view->createNewProject());
        projectDeleteButton.setOnClickListener(view->confirmDeleteCurrentProject());
        scriptModeGroup.setOnCheckedChangeListener((group,checkedId)->{
            if(!applyingProject && currentProject!=null && !currentProject.id.isEmpty()){
                getPreferencesStore().edit().putString("project_script_mode_"+currentProject.id, checkedId==R.id.script_mode_segments?"segments":"single").apply();
            }
            updateScriptModeVisibility();
        });
        segmentsPauseSpinner.setAdapter(new ArrayAdapter<>(this,android.R.layout.simple_spinner_dropdown_item,new String[]{"段间停顿：无停顿","段间停顿：200 ms","段间停顿：300 ms","段间停顿：500 ms","段间停顿：800 ms","段间停顿：1200 ms"}));
        updatingPauseSpinner = true;
        segmentsPauseSpinner.setSelection(2);
        segmentsPauseSpinner.setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener(){
            @Override public void onItemSelected(android.widget.AdapterView<?> parent,View view,int position,long id){
                if(!pauseSpinnerInitialized){pauseSpinnerInitialized=true;updatingPauseSpinner=false;return;}
                if(updatingPauseSpinner){updatingPauseSpinner=false;return;}
                if(position>=0&&position<PAUSE_OPTIONS.length){
                    defaultSegmentPauseMs=PAUSE_OPTIONS[position];
                    for(ScriptSegment seg:scriptSegments)seg.pauseMs=defaultSegmentPauseMs;
                    scheduleProjectSave();
                }
            }
            @Override public void onNothingSelected(android.widget.AdapterView<?> parent){}
        });
        segmentsSplitButton.setOnClickListener(view->splitScriptToSegments());
        segmentsAddButton.setOnClickListener(view->addScriptSegment());
        segmentsImportButton.setOnClickListener(view -> importDialogue());
        segmentsExportScriptButton.setOnClickListener(view -> copyStructuredScriptMarkdown());
        populateTagPresetChips(designTagsPresets, designTagsInput);
        populateTagPresetChips(cloneTagsPresets, cloneTagsInput);
        if (designTagsInput != null && designTagsInput.getText().toString().trim().isEmpty()) {
            designTagsInput.setText("温柔, 叙事");
        }
        formatSpinner.setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener() {
            @Override public void onItemSelected(android.widget.AdapterView<?> parent, View view, int position, long id) { updateSoundstageSubtitle(); }
            @Override public void onNothingSelected(android.widget.AdapterView<?> parent) {}
        });
        segmentsGenerateAllButton.setOnClickListener(view -> {
            if (segmentBatchActive) {
                stopSegmentBatch = true;
                segmentsGenerateAllButton.setEnabled(false);
                setStatus("当前段结束后停止。", false);
            } else generateAllPendingSegments(false);
        });
        segmentsRetryButton.setOnClickListener(view -> generateAllPendingSegments(true));
        segmentsMergeButton.setOnClickListener(view -> chooseSegmentExport());

        // 导演指令预设模板
        for (String[] preset : DIRECTOR_PRESETS) {
            Button chip = new Button(this);
            chip.setText(preset[0]);
            chip.setTextSize(11);
            chip.setAllCaps(false);
            chip.setPadding(22, 6, 22, 6);
            chip.setMinHeight(32);
            chip.setBackgroundResource(R.drawable.button_secondary_background);
            chip.setBackgroundTintList(null);
            chip.setStateListAnimator(null);
            chip.setTextColor(getColor(R.color.iris));
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            lp.setMargins(0, 0, 8, 4);
            chip.setLayoutParams(lp);
            chip.setOnClickListener(v -> { directionInput.setText(preset[1]); scheduleProjectSave(); });
            directorPresetsContainer.addView(chip);
        }

        // 统一底部进度条与倍速播放器控制
        playerBarPlayPause.setOnClickListener(view -> togglePlayback());
        playerBarSpeed.setOnClickListener(view -> cyclePlaybackSpeed());
        playerBarClose.setOnClickListener(view -> releasePlayer());
        playerBarSeekbar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override public void onProgressChanged(SeekBar seekBar, int progress, boolean fromUser) {
                if (fromUser && player != null && playerPrepared) {
                    try {
                        int dur = Math.max(1, player.getDuration());
                        playerBarTime.setText(formatClock(progress) + " / " + formatClock(dur));
                    } catch (Exception ignored) {}
                }
            }
            @Override public void onStartTrackingTouch(SeekBar seekBar) { seekingPlayerBar = true; }
            @Override public void onStopTrackingTouch(SeekBar seekBar) {
                seekingPlayerBar = false;
                if (player != null && playerPrepared) {
                    try { player.seekTo(seekBar.getProgress()); } catch (Exception ignored) {}
                }
            }
        });

        android.widget.AdapterView.OnItemSelectedListener voiceFilterListener=new android.widget.AdapterView.OnItemSelectedListener(){
            @Override public void onItemSelected(android.widget.AdapterView<?> parent,View view,int position,long id){refreshStudioVoices(null);}
            @Override public void onNothingSelected(android.widget.AdapterView<?> parent){}
        };
        studioOriginFilter.setOnItemSelectedListener(voiceFilterListener); studioLanguageFilter.setOnItemSelectedListener(voiceFilterListener); studioGenderFilter.setOnItemSelectedListener(voiceFilterListener);
        studioVoiceSearch.addTextChangedListener(simpleWatcher(()->refreshStudioVoices(null)));
        voiceSpinner.setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener(){
            @Override public void onItemSelected(android.widget.AdapterView<?> parent,View view,int position,long id){if(position>=0&&position<filteredVoiceOptions.size()){VoiceCatalog.VoiceOption picked=filteredVoiceOptions.get(position);boolean changed=selectedVoiceOption!=null&&!picked.id.equals(selectedVoiceOption.id);selectedVoiceOption=picked;if(voiceSpinnerInitialized&&changed){rememberVoice(picked.id);scheduleProjectSave();}voiceSpinnerInitialized=true;showSelectedVoice();}}
            @Override public void onNothingSelected(android.widget.AdapterView<?> parent){selectedVoiceOption=null;showSelectedVoice();}
        });
        directionInput.addTextChangedListener(simpleWatcher(this::scheduleProjectSave));
        
        // 字数统计
        textInput.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
            @Override public void onTextChanged(CharSequence s, int start, int before, int count) {}
            @Override public void afterTextChanged(android.text.Editable s) {
                textCounter.setText(String.format(Locale.getDefault(), "%d / 16000 字", s.length()));
                textCounter.setTextColor(getColor(s.length()>15000?R.color.error:R.color.muted));
                scheduleProjectSave();
            }
        });
        projectTitleInput.addTextChangedListener(simpleWatcher(() -> { scheduleProjectSave(); updateSoundstageSubtitle(); }));

        TextWatcher designWatcher=simpleWatcher(this::composeDesignPrompt);
        designAgeInput.addTextChangedListener(designWatcher); designGenderInput.addTextChangedListener(designWatcher); designTextureInput.addTextChangedListener(designWatcher);
        designEmotionInput.addTextChangedListener(designWatcher); designPaceInput.addTextChangedListener(designWatcher); designRoleInput.addTextChangedListener(designWatcher);
        descriptionInput.addTextChangedListener(simpleWatcher(this::validateDesignPrompt));

        // 细粒度标签（4 色柔和胶囊，与 Web 创作台一致）
        String[] audioTags = {"开心", "悲伤", "愤怒", "温柔", "紧张", "轻笑", "大笑", "抽泣", "深呼吸", "叹气", "小声", "提高音量", "语速加快", "停顿片刻", "气声", "沙哑"};
        int[] tagColors = {getColor(R.color.iris_hover), getColor(R.color.sky), getColor(R.color.mint_dark), getColor(R.color.ochre)};
        int[] tagBgColors = {getColor(R.color.iris_soft), getColor(R.color.sky_soft), getColor(R.color.success_soft), getColor(R.color.ochre_soft)};
        LinearLayout tagRow=null;
        for (int tagIndex=0;tagIndex<audioTags.length;tagIndex++) {
            String tag=audioTags[tagIndex];
            if(tagIndex%4==0){tagRow=new LinearLayout(this);tagRow.setOrientation(LinearLayout.HORIZONTAL);tagsContainer.addView(tagRow,new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT,LinearLayout.LayoutParams.WRAP_CONTENT));}
            Button tagButton = new Button(this);
            tagButton.setText("["+tag+"]");
            tagButton.setTextSize(12);
            tagButton.setAllCaps(false);
            tagButton.setPadding(16, 8, 16, 8);
            tagButton.setMinHeight(36);
            int tone = tagIndex % 4;
            int fg = tagColors[tone];
            int bg = tagBgColors[tone];
            int stroke = android.graphics.Color.argb(92, android.graphics.Color.red(fg), android.graphics.Color.green(fg), android.graphics.Color.blue(fg));
            tagButton.setBackground(roundedSurface(bg, stroke, 9));
            tagButton.setBackgroundTintList(null);
            tagButton.setStateListAnimator(null);
            tagButton.setTextColor(fg);
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT,1f);
            params.setMargins(0, 0, 8, 8);
            tagButton.setLayoutParams(params);
            tagButton.setOnClickListener(view -> insertTag(tag));
            if(tagRow!=null)tagRow.addView(tagButton);
        }
        singingTagButton=new Button(this);singingTagButton.setText("♫  唱歌");singingTagButton.setTextSize(12);singingTagButton.setAllCaps(false);singingTagButton.setBackground(roundedSurface(getColor(R.color.iris_soft),getColor(R.color.mode_tab_stroke),9));singingTagButton.setBackgroundTintList(null);singingTagButton.setStateListAnimator(null);singingTagButton.setTextColor(getColor(R.color.iris_hover));singingTagButton.setOnClickListener(view->{String value=textInput.getText().toString();if(!value.startsWith("(唱歌)"))textInput.setText("(唱歌)"+value);});
        Button clearTagsButton=new Button(this);clearTagsButton.setText(R.string.clear_inline_tags);clearTagsButton.setTextSize(12);clearTagsButton.setAllCaps(false);int errFg=getColor(R.color.error);int errStroke=android.graphics.Color.argb(105,android.graphics.Color.red(errFg),android.graphics.Color.green(errFg),android.graphics.Color.blue(errFg));clearTagsButton.setBackground(roundedSurface(getColor(R.color.danger_soft),errStroke,9));clearTagsButton.setBackgroundTintList(null);clearTagsButton.setStateListAnimator(null);clearTagsButton.setTextColor(errFg);clearTagsButton.setOnClickListener(view->clearInlineTags());
        LinearLayout singingRow=new LinearLayout(this);
        LinearLayout.LayoutParams singLp=new LinearLayout.LayoutParams(0,LinearLayout.LayoutParams.WRAP_CONTENT,1f);singLp.setMargins(0,0,8,0);
        singingRow.addView(singingTagButton,singLp);
        singingRow.addView(clearTagsButton,new LinearLayout.LayoutParams(0,LinearLayout.LayoutParams.WRAP_CONTENT,1f));
        tagsContainer.addView(singingRow);

        // 外观配色、字号和主题切换
        appearanceGroup.setOnCheckedChangeListener((group, checkedId) -> {
            if(updatingSettingsControls)return;
            String appearance = "auto";
            if (checkedId == R.id.appearance_light) appearance = "light";
            else if (checkedId == R.id.appearance_dark) appearance = "dark";
            if (!appearance.equals(pendingAppearance)) {
                pendingAppearance = appearance;
                getPreferencesStore().edit()
                    .putString("appearance", pendingAppearance)
                    .putString("font_size", pendingFontSize)
                    .putString("theme", pendingTheme)
                    .putBoolean("reopen_settings_page", true)
                    .apply();
                recreate();
            }
        });

        fontSizeGroup.setOnCheckedChangeListener((group, checkedId) -> {
            if(updatingSettingsControls)return;
            String fontSize = "standard";
            if (checkedId == R.id.font_small) fontSize = "small";
            else if (checkedId == R.id.font_large) fontSize = "large";
            else if (checkedId == R.id.font_extra_large) fontSize = "extra-large";
            pendingFontSize=fontSize;
            applyAppearance();
        });

        themeGroup.setOnCheckedChangeListener((group, checkedId) -> {
            if(updatingSettingsControls)return;
            String theme = "iris";
            if (checkedId == R.id.theme_ocean) theme = "ocean";
            else if (checkedId == R.id.theme_forest) theme = "forest";
            else if (checkedId == R.id.theme_amber) theme = "amber";
            pendingTheme=theme;
            applyAppearance();
        });

        // 恢复默认、测试连接和保存设置
        settingsResetButton.setOnClickListener(view -> {
            boolean appearanceChanged = !"auto".equals(pendingAppearance);
            updatingSettingsControls = true;
            appearanceGroup.check(R.id.appearance_auto);
            fontSizeGroup.check(R.id.font_standard);
            themeGroup.check(R.id.theme_iris);
            updatingSettingsControls = false;
            pendingAppearance="auto";pendingFontSize="standard";pendingTheme="iris";
            getPreferencesStore().edit().putString("appearance","auto").putString("font_size","standard").putString("theme","iris").putBoolean("reopen_settings_page",appearanceChanged).apply();
            if (appearanceChanged) {
                recreate();
                return;
            }
            applyAppearance();
            Toast.makeText(this, "已恢复默认外观", Toast.LENGTH_SHORT).show();
        });
        settingsTestConnectionButton.setOnClickListener(view -> testMimoConnection());
        settingsSaveButton.setOnClickListener(view -> {
            String font=pendingFontSize,theme=pendingTheme,appearance=pendingAppearance;if(saveApiFromSettings(false)){getPreferencesStore().edit().putString("font_size",font).putString("theme",theme).putString("appearance",appearance).apply();pendingFontSize=font;pendingTheme=theme;pendingAppearance=appearance;loadSettingsPage();Toast.makeText(this,"设置已保存并立即生效",Toast.LENGTH_SHORT).show();}
        });
        settingsClearApi.setOnCheckedChangeListener((button,checked)->button.setText(checked?"保存后清除当前 Key":"清除当前 Key"));
        settingsApiKeyInput.addTextChangedListener(simpleWatcher(()->{if(!settingsApiKeyInput.getText().toString().isEmpty()&&settingsClearApi.isChecked())settingsClearApi.setChecked(false);}));
        consentCheck.setOnCheckedChangeListener((button,checked)->updateCloneActions());
        clonePreviewTextInput.addTextChangedListener(simpleWatcher(this::updateCloneActions));

        updateMode(R.id.mode_preset);
        loadProject();
        seedDesignForm();
        clonePreviewTextInput.setText(VoiceCatalog.CN_PREVIEW);
        refreshStudioVoices("system-preset-冰糖");
        loadRecentVersions();
        applyAppearance();
    }

    private TextWatcher simpleWatcher(Runnable action) {
        return new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) { }
            @Override public void onTextChanged(CharSequence s, int start, int before, int count) { }
            @Override public void afterTextChanged(android.text.Editable s) { action.run(); }
        };
    }

    private void loadProject(){
        allProjects = mobileStore.listProjects();
        if (allProjects.isEmpty()) {
            MobileStore.Project created = mobileStore.getOrCreateProject();
            allProjects = mobileStore.listProjects();
            currentProject = created;
        } else {
            currentProject = allProjects.get(0);
        }
        refreshProjectSpinner();
        applyCurrentProjectToViews();
    }

    private void refreshProjectSpinner() {
        updatingProjectSpinner = true;
        allProjects = mobileStore.listProjects();
        List<String> titles = new ArrayList<>();
        int selectedIdx = 0;
        for (int i = 0; i < allProjects.size(); i++) {
            MobileStore.Project p = allProjects.get(i);
            titles.add(p.title.isEmpty() ? "未命名作品" : p.title);
            if (currentProject != null && p.id.equals(currentProject.id)) selectedIdx = i;
        }
        projectSpinner.setAdapter(new ArrayAdapter<>(this, android.R.layout.simple_spinner_dropdown_item, titles));
        if (!titles.isEmpty()) projectSpinner.setSelection(selectedIdx);
        projectDeleteButton.setEnabled(allProjects.size() > 1);
        updatingProjectSpinner = false;
    }

    private void applyCurrentProjectToViews() {
        if (currentProject == null) return;
        applyingProject = true;
        projectTitleInput.setText(currentProject.title);
        textInput.setText(currentProject.script);
        directionInput.setText(currentProject.direction);
        scriptSegments.clear();
        if (currentProject.segmentsJson != null && !currentProject.segmentsJson.isEmpty()) {
            try {
                JSONArray arr = new JSONArray(currentProject.segmentsJson);
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject o = arr.getJSONObject(i);
                    ScriptSegment s = new ScriptSegment();
                    s.id = optNonNull(o, "id", java.util.UUID.randomUUID().toString());
                    s.voiceAssetId = optNonNull(o, "voiceAssetId", "");
                    s.role = optNonNull(o, "role", "");
                    s.direction = optNonNull(o, "direction", "");
                    s.text = optNonNull(o, "text", "");
                    s.pauseMs = o.optInt("pauseMs", defaultSegmentPauseMs);
                    s.generationId = optNonNull(o, "generationId", "");
                    s.audioUri = optNonNull(o, "audioUri", "");
                    scriptSegments.add(s);
                }
            } catch (Exception ignored) {}
        }
        if (!scriptSegments.isEmpty()) {
            defaultSegmentPauseMs = scriptSegments.get(0).pauseMs;
            int pauseIdx = 2;
            for (int i = 0; i < PAUSE_OPTIONS.length; i++) {
                if (PAUSE_OPTIONS[i] == defaultSegmentPauseMs) { pauseIdx = i; break; }
            }
            if (segmentsPauseSpinner != null && segmentsPauseSpinner.getSelectedItemPosition() != pauseIdx) {
                updatingPauseSpinner = true;
                segmentsPauseSpinner.setSelection(pauseIdx);
            }
        }
        if ("design".equals(currentProject.defaultMode)) modeGroup.check(R.id.mode_design);
        else if ("clone".equals(currentProject.defaultMode)) modeGroup.check(R.id.mode_clone);
        else modeGroup.check(R.id.mode_preset);
        if (!currentProject.voiceId.isEmpty()) refreshStudioVoices(currentProject.voiceId);
        String rememberedMode = getPreferencesStore().getString("project_script_mode_" + currentProject.id, "");
        int targetModeId = "segments".equals(rememberedMode) ? R.id.script_mode_segments
            : "single".equals(rememberedMode) ? R.id.script_mode_single
            : (scriptSegments.isEmpty() ? R.id.script_mode_single : R.id.script_mode_segments);
        scriptModeGroup.check(targetModeId);
        applyingProject = false;
        updateScriptModeVisibility();
        renderScriptSegments();
        loadRecentVersions();
    }

    private void switchToProject(MobileStore.Project target) {
        if (pendingProjectSave != null) { handler.removeCallbacks(pendingProjectSave); pendingProjectSave.run(); }
        currentProject = target;
        applyCurrentProjectToViews();
        setStatus("", false);
    }

    private void createNewProject() {
        if (pendingProjectSave != null) { handler.removeCallbacks(pendingProjectSave); pendingProjectSave.run(); }
        MobileStore.Project next = new MobileStore.Project();
        next.id = java.util.UUID.randomUUID().toString();
        next.title = "新作品 " + (allProjects.size() + 1);
        next.script = "";
        next.voiceId = selectedVoiceOption != null ? selectedVoiceOption.id : "";
        next.direction = directionInput.getText().toString();
        next.updatedAt = System.currentTimeMillis();
        mobileStore.saveProject(next);
        currentProject = next;
        refreshProjectSpinner();
        applyCurrentProjectToViews();
        setStatus("已新建项目“" + next.title + "”。", false);
    }

    private void confirmDeleteCurrentProject() {
        if (currentProject == null || allProjects.size() <= 1) return;
        new AlertDialog.Builder(this)
            .setTitle("删除项目“" + currentProject.title + "”？")
            .setMessage("草稿与分段编排会被移除，已生成的历史音频不受影响。")
            .setNegativeButton("取消", null)
            .setPositiveButton("删除项目", (d, w) -> {
                if (pendingProjectSave != null) {
                    handler.removeCallbacks(pendingProjectSave);
                    pendingProjectSave = null;
                }
                mobileStore.deleteProject(currentProject.id);
                allProjects = mobileStore.listProjects();
                currentProject = allProjects.isEmpty() ? mobileStore.getOrCreateProject() : allProjects.get(0);
                refreshProjectSpinner();
                applyCurrentProjectToViews();
                setStatus("项目已删除。", false);
            }).show();
    }

    private String serializeSegments() {
        if (scriptSegments.isEmpty()) return "";
        JSONArray arr = new JSONArray();
        for (ScriptSegment s : scriptSegments) {
            try {
                arr.put(new JSONObject()
                    .put("id", s.id)
                    .put("role", s.role)
                    .put("voiceAssetId", s.voiceAssetId)
                    .put("direction", s.direction)
                    .put("text", s.text)
                    .put("pauseMs", s.pauseMs)
                    .put("generationId", s.generationId)
                    .put("audioUri", s.audioUri));
            } catch (Exception ignored) {}
        }
        return arr.toString();
    }

    private void scheduleProjectSave(){
        if(currentProject==null || applyingProject)return;
        if(pendingProjectSave!=null)handler.removeCallbacks(pendingProjectSave);
        pendingProjectSave=()->{
            pendingProjectSave = null;
            String previousTitle = currentProject.title;
            currentProject.title=projectTitleInput.getText().toString().trim();
            if(currentProject.title.isEmpty())currentProject.title="第一段声音";
            currentProject.script=textInput.getText().toString();
            currentProject.voiceId=selectedVoiceOption!=null?selectedVoiceOption.id:"";
            currentProject.direction=directionInput.getText().toString();
            currentProject.segmentsJson=serializeSegments();
            currentProject.defaultMode=modeName(modeGroup.getCheckedRadioButtonId());
            currentProject.updatedAt=System.currentTimeMillis();
            mobileStore.saveProject(currentProject);
            if(!currentProject.title.equals(previousTitle))refreshProjectSpinner();
            if(progressBar.getVisibility()!=View.VISIBLE)setStatus("草稿已保存 "+new SimpleDateFormat("HH:mm",Locale.getDefault()).format(new Date()),false);
        };
        handler.postDelayed(pendingProjectSave,700);
    }

    private void clearInlineTags() {
        String current = textInput.getText().toString();
        String cleaned = current.replaceAll("\\[[^\\]]+\\]", "").replaceFirst("^\\(唱歌\\)", "").trim();
        if (cleaned.equals(current.trim())) {
            Toast.makeText(this, "文本中没有可清除的标签", Toast.LENGTH_SHORT).show();
            return;
        }
        textInput.setText(cleaned);
        Toast.makeText(this, "已清除内联标签", Toast.LENGTH_SHORT).show();
    }

    private void updateScriptModeVisibility() {
        boolean synthesis = modeGroup.getCheckedRadioButtonId() == R.id.mode_preset;
        boolean segMode = synthesis && scriptModeGroup.getCheckedRadioButtonId() == R.id.script_mode_segments;
        scriptModeGroup.setVisibility(synthesis ? View.VISIBLE : View.GONE);
        segmentsPanel.setVisibility(segMode ? View.VISIBLE : View.GONE);
        boolean showSingle = synthesis && !segMode;
        presetControls.setVisibility(showSingle ? View.VISIBLE : View.GONE);
        directionLabel.setVisibility(showSingle ? View.VISIBLE : View.GONE);
        directorPresetsScroll.setVisibility(showSingle ? View.VISIBLE : View.GONE);
        directionInput.setVisibility(showSingle ? View.VISIBLE : View.GONE);
        speechLabel.setVisibility(showSingle ? View.VISIBLE : View.GONE);
        textInput.setVisibility(showSingle ? View.VISIBLE : View.GONE);
        textCounter.setVisibility(showSingle ? View.VISIBLE : View.GONE);
        tagsCard.setVisibility(showSingle ? View.VISIBLE : View.GONE);
        outputResultPanel.setVisibility(showSingle ? View.VISIBLE : View.GONE);
        if (segMode) renderScriptSegments();
    }

    private void splitScriptToSegments() {
        String raw = textInput.getText().toString().trim();
        if (raw.isEmpty()) { Toast.makeText(this, "单段文本为空，请先输入文本或点击添加段落", Toast.LENGTH_SHORT).show(); return; }
        String[] parts = raw.split("\\r?\\n\\s*\\r?\\n+");
        if (parts.length <= 1) parts = raw.split("\\r?\\n+");
        scriptSegments.clear();
        String voiceId = selectedVoiceOption != null ? selectedVoiceOption.id : (!allVoiceOptions.isEmpty() ? allVoiceOptions.get(0).id : "");
        String dir = directionInput.getText().toString().trim();
        for (String part : parts) {
            String trimmed = part.trim();
            if (trimmed.isEmpty()) continue;
            ScriptSegment seg = new ScriptSegment();
            seg.id = java.util.UUID.randomUUID().toString();
            seg.voiceAssetId = voiceId;
            seg.direction = dir;
            seg.text = trimmed;
            seg.pauseMs = defaultSegmentPauseMs;
            scriptSegments.add(seg);
        }
        renderScriptSegments();
        scheduleProjectSave();
    }

    private void addScriptSegment() {
        ScriptSegment seg = new ScriptSegment();
        seg.id = java.util.UUID.randomUUID().toString();
        seg.voiceAssetId = selectedVoiceOption != null ? selectedVoiceOption.id : (!allVoiceOptions.isEmpty() ? allVoiceOptions.get(0).id : "");
        seg.direction = directionInput.getText().toString().trim();
        seg.text = "";
        seg.pauseMs = defaultSegmentPauseMs;
        scriptSegments.add(seg);
        renderScriptSegments();
        scheduleProjectSave();
    }

    private void populateTagPresetChips(LinearLayout container, EditText targetInput) {
        if (container == null || targetInput == null) return;
        container.removeAllViews();
        float d = getResources().getDisplayMetrics().density;
        for (int i = 0; i < VOICE_TAG_PRESETS.length; i++) {
            final String preset = VOICE_TAG_PRESETS[i];
            Button chip = new Button(this);
            chip.setText("+" + preset);
            chip.setTextSize(11);
            chip.setAllCaps(false);
            chip.setMinWidth(0);
            chip.setMinimumWidth(0);
            chip.setMinHeight((int) (30 * d));
            chip.setMinimumHeight((int) (30 * d));
            chip.setPadding((int) (10 * d), (int) (4 * d), (int) (10 * d), (int) (4 * d));
            chip.setBackground(roundedSurface(getColor(R.color.surface_muted), getColor(R.color.border), 8));
            chip.setBackgroundTintList(null);
            chip.setStateListAnimator(null);
            chip.setTextColor(getColor(R.color.muted));
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            lp.setMargins(0, 0, (int) (6 * d), 0);
            chip.setLayoutParams(lp);
            chip.setOnClickListener(v -> toggleVoiceTagInInput(targetInput, preset));
            container.addView(chip);
        }
    }

    private void toggleVoiceTagInInput(EditText input, String tag) {
        List<String> tags = parseTagList(input.getText().toString());
        if (tags.contains(tag)) tags.remove(tag);
        else if (tags.size() < 8) tags.add(tag);
        else Toast.makeText(this, "最多添加 8 个标签", Toast.LENGTH_SHORT).show();
        input.setText(String.join(", ", tags));
        input.setSelection(input.getText().length());
    }

    private List<String> parseTagList(String raw) {
        List<String> out = new ArrayList<>();
        if (raw == null || raw.trim().isEmpty()) return out;
        for (String part : raw.split("[,，、;；\\s]+")) {
            String t = part.trim();
            if (!t.isEmpty() && t.length() <= 16 && !out.contains(t) && out.size() < 8) out.add(t);
        }
        return out;
    }

    private String normalizeTagCsv(String raw) {
        return String.join(",", parseTagList(raw));
    }

    private void updateSoundstageSubtitle() {
        if (soundstageSubtitle == null) return;
        String title = projectTitleInput != null ? projectTitleInput.getText().toString().trim() : "";
        if (title.isEmpty()) title = currentProject != null && !currentProject.title.isEmpty() ? currentProject.title : "未命名作品";
        boolean segMode = scriptModeGroup != null && scriptModeGroup.getCheckedRadioButtonId() == R.id.script_mode_segments;
        String suffix;
        if (segMode) {
            suffix = scriptSegments.size() + " 段脚本";
        } else {
            String voiceName = selectedVoiceOption != null ? selectedVoiceOption.name : "未选音色";
            String fmt = formatSpinner != null && formatSpinner.getSelectedItemPosition() == 1 ? "MP3" : "WAV";
            suffix = voiceName + " · " + fmt;
        }
        soundstageSubtitle.setText("当前项目：" + title + " · " + suffix);
    }

    private VoiceCatalog.VoiceOption matchVoiceByQuery(String query, List<VoiceCatalog.VoiceOption> voices) {
        if (query == null) return null;
        String needle = query.trim().toLowerCase(Locale.ROOT);
        if (needle.isEmpty()) return null;
        for (VoiceCatalog.VoiceOption v : voices) {
            if (v.id.toLowerCase(Locale.ROOT).equals(needle) || v.name.toLowerCase(Locale.ROOT).equals(needle)) return v;
        }
        for (VoiceCatalog.VoiceOption v : voices) {
            if (v.name.toLowerCase(Locale.ROOT).contains(needle) || needle.contains(v.name.toLowerCase(Locale.ROOT))) return v;
        }
        return null;
    }

    private static final class ParsedRoleDef {
        String voiceId = "";
        String direction = "";
    }

    private List<ScriptSegment> parseStructuredScriptText(String rawText, List<VoiceCatalog.VoiceOption> voices) {
        List<ScriptSegment> out = new ArrayList<>();
        if (rawText == null || rawText.trim().isEmpty()) return out;
        String fallbackVoiceId = selectedVoiceOption != null ? selectedVoiceOption.id : (voices.isEmpty() ? "" : voices.get(0).id);
        String fallbackDirection = directionInput != null ? directionInput.getText().toString().trim() : "";
        int parsedPauseMs = defaultSegmentPauseMs;
        Map<String, ParsedRoleDef> roleDefs = new java.util.LinkedHashMap<>();
        for (ScriptSegment existing : scriptSegments) {
            if (!existing.role.isEmpty() && !roleDefs.containsKey(existing.role)) {
                ParsedRoleDef def = new ParsedRoleDef();
                def.voiceId = existing.voiceAssetId;
                def.direction = existing.direction;
                roleDefs.put(existing.role, def);
            }
        }
        String normalized = rawText.replace("\r\n", "\n").replace("\r", "\n");
        String body = normalized;
        // 1. Standard YAML Frontmatter (--- ... ---)
        java.util.regex.Matcher fm = java.util.regex.Pattern.compile("^\\s*---\\s*\\n([\\s\\S]*?)\\n---\\s*(?:\\n|$)").matcher(normalized);
        if (fm.find()) {
            String yaml = fm.group(1);
            body = normalized.substring(fm.end());
            boolean inVoices = false;
            String currentYamlRole = null;
            for (String rawLine : yaml.split("\n")) {
                String trimmed = rawLine.trim();
                if (trimmed.isEmpty() || trimmed.startsWith("#")) continue;
                int indent = 0;
                while (indent < rawLine.length() && rawLine.charAt(indent) == ' ') indent++;
                if (indent == 0) {
                    currentYamlRole = null;
                    if (trimmed.matches("^voices\\s*:$")) { inVoices = true; continue; }
                    inVoices = false;
                    java.util.regex.Matcher pm = java.util.regex.Pattern.compile("^pause\\s*:\\s*(\\d+)").matcher(trimmed);
                    if (pm.find()) {
                        try { parsedPauseMs = Math.max(0, Math.min(5000, Integer.parseInt(pm.group(1)))); } catch (Exception ignored) {}
                    }
                    continue;
                }
                if (!inVoices) continue;
                if (indent <= 2) {
                    java.util.regex.Matcher rm = java.util.regex.Pattern.compile("^([^:：]+?)\\s*[:：]\\s*(.*)$").matcher(trimmed);
                    if (rm.matches()) {
                        String role = rm.group(1).trim();
                        String rest = rm.group(2).trim();
                        currentYamlRole = role;
                        ParsedRoleDef def = roleDefs.computeIfAbsent(role, k -> new ParsedRoleDef());
                        if (!rest.isEmpty()) {
                            String[] parts = rest.split("\\|", 2);
                            VoiceCatalog.VoiceOption mv = matchVoiceByQuery(parts[0], voices);
                            if (mv != null) def.voiceId = mv.id;
                            if (parts.length > 1) def.direction = parts[1].trim();
                        }
                    }
                } else if (currentYamlRole != null) {
                    ParsedRoleDef def = roleDefs.computeIfAbsent(currentYamlRole, k -> new ParsedRoleDef());
                    java.util.regex.Matcher km = java.util.regex.Pattern.compile("^(voice|音色|direction|导演|提示词)\\s*[:：]\\s*(.*)$").matcher(trimmed);
                    if (km.matches()) {
                        String k = km.group(1);
                        String val = km.group(2).trim();
                        if ("voice".equals(k) || "音色".equals(k)) {
                            VoiceCatalog.VoiceOption mv = matchVoiceByQuery(val, voices);
                            if (mv != null) def.voiceId = mv.id;
                        } else {
                            def.direction = val;
                        }
                    }
                }
            }
        }
        // 2. Parse shorthand role definitions + dialogue lines with optional Fountain inline overrides
        java.util.regex.Pattern shorthandEq = java.util.regex.Pattern.compile("^@?([^:：=\\n]{1,24})\\s*=\\s*(.+)$");
        java.util.regex.Pattern shorthandAt = java.util.regex.Pattern.compile("^@([^:：\\n]{1,24})\\s*[:：]\\s*(.+)$");
        java.util.regex.Pattern dialoguePat = java.util.regex.Pattern.compile("^([^:：\\n]{1,36})\\s*[:：]\\s*(.*)$");
        java.util.regex.Pattern inlineCuePat = java.util.regex.Pattern.compile("^(.+?)[（(]([^）)]+)[）)]\\s*$");
        boolean headerSection = true;
        ScriptSegment lastSeg = null;
        for (String rawLine : body.split("\n")) {
            String line = rawLine.trim();
            if (line.isEmpty()) {
                if (!out.isEmpty()) headerSection = false;
                continue;
            }
            if (line.startsWith("#") || line.equals("---")) continue;
            java.util.regex.Matcher eqM = shorthandEq.matcher(line);
            if (headerSection && eqM.matches()) {
                String role = eqM.group(1).trim();
                String[] parts = eqM.group(2).trim().split("\\|", 2);
                ParsedRoleDef def = roleDefs.computeIfAbsent(role, k -> new ParsedRoleDef());
                VoiceCatalog.VoiceOption mv = matchVoiceByQuery(parts[0], voices);
                if (mv != null) def.voiceId = mv.id;
                if (parts.length > 1) def.direction = parts[1].trim();
                continue;
            }
            java.util.regex.Matcher atM = shorthandAt.matcher(line);
            if (headerSection && atM.matches()) {
                String role = atM.group(1).trim();
                String[] parts = atM.group(2).trim().split("\\|", 2);
                ParsedRoleDef def = roleDefs.computeIfAbsent(role, k -> new ParsedRoleDef());
                VoiceCatalog.VoiceOption mv = matchVoiceByQuery(parts[0], voices);
                if (mv != null) def.voiceId = mv.id;
                if (parts.length > 1) def.direction = parts[1].trim();
                continue;
            }
            java.util.regex.Matcher dm = dialoguePat.matcher(line);
            if (dm.matches() && !dm.group(2).trim().startsWith("//")) {
                String speakerRaw = dm.group(1).trim();
                String content = dm.group(2).trim();
                // Check if header shorthand "旁白：冰糖" (exact voice name only, before dialogue starts)
                if (headerSection && out.isEmpty() && !content.isEmpty()) {
                    String[] parts = content.split("\\|", 2);
                    VoiceCatalog.VoiceOption mv = matchVoiceByQuery(parts[0], voices);
                    if (mv != null && parts[0].trim().length() <= 20) {
                        ParsedRoleDef def = roleDefs.computeIfAbsent(speakerRaw, k -> new ParsedRoleDef());
                        def.voiceId = mv.id;
                        if (parts.length > 1) def.direction = parts[1].trim();
                        continue;
                    }
                }
                headerSection = false;
                String role = speakerRaw;
                String inlineDir = "";
                java.util.regex.Matcher cm = inlineCuePat.matcher(speakerRaw);
                if (cm.matches()) {
                    role = cm.group(1).trim();
                    inlineDir = cm.group(2).trim();
                }
                if (content.isEmpty()) continue;
                ParsedRoleDef def = roleDefs.get(role);
                ScriptSegment seg = new ScriptSegment();
                seg.id = java.util.UUID.randomUUID().toString();
                seg.role = role;
                seg.voiceAssetId = (def != null && !def.voiceId.isEmpty()) ? def.voiceId : fallbackVoiceId;
                String baseDir = (def != null && !def.direction.isEmpty()) ? def.direction : fallbackDirection;
                seg.direction = combineDirections(baseDir, inlineDir);
                seg.text = content;
                seg.pauseMs = parsedPauseMs;
                out.add(seg);
                lastSeg = seg;
                continue;
            }
            headerSection = false;
            if (lastSeg != null) {
                lastSeg.text = lastSeg.text + "\n" + line;
            } else {
                ScriptSegment seg = new ScriptSegment();
                seg.id = java.util.UUID.randomUUID().toString();
                seg.role = "旁白";
                ParsedRoleDef def = roleDefs.get("旁白");
                seg.voiceAssetId = (def != null && !def.voiceId.isEmpty()) ? def.voiceId : fallbackVoiceId;
                seg.direction = (def != null && !def.direction.isEmpty()) ? def.direction : fallbackDirection;
                seg.text = line;
                seg.pauseMs = parsedPauseMs;
                out.add(seg);
                lastSeg = seg;
            }
        }
        defaultSegmentPauseMs = parsedPauseMs;
        return out;
    }

    private void copyStructuredScriptMarkdown() {
        if (scriptSegments.isEmpty()) {
            Toast.makeText(this, "当前还没有多段脚本可复制", Toast.LENGTH_SHORT).show();
            return;
        }
        List<VoiceCatalog.VoiceOption> voices = allVoiceOptions.isEmpty() ? VoiceCatalog.all(mobileStore, getPreferencesStore()) : allVoiceOptions;
        Map<String, String> voiceNames = new java.util.HashMap<>();
        for (VoiceCatalog.VoiceOption v : voices) voiceNames.put(v.id, v.name);
        Map<String, ScriptSegment> roleDefaults = new java.util.LinkedHashMap<>();
        Map<String, List<String>> roleDirectionsMap = new java.util.LinkedHashMap<>();
        for (ScriptSegment seg : scriptSegments) {
            if (!seg.role.isEmpty()) {
                String r = normalizeRoleName(seg.role);
                roleDefaults.putIfAbsent(r, seg);
                roleDirectionsMap.computeIfAbsent(r, k -> new ArrayList<>()).add(seg.direction);
            }
        }
        Map<String, String> roleBaseDirs = new java.util.LinkedHashMap<>();
        for (Map.Entry<String, List<String>> e : roleDirectionsMap.entrySet()) {
            roleBaseDirs.put(e.getKey(), inferRoleBaseDirection(e.getValue()));
        }
        StringBuilder sb = new StringBuilder();
        sb.append("---\n");
        sb.append("pause: ").append(defaultSegmentPauseMs).append("\n");
        if (!roleDefaults.isEmpty()) {
            sb.append("voices:\n");
            for (Map.Entry<String, ScriptSegment> entry : roleDefaults.entrySet()) {
                ScriptSegment s = entry.getValue();
                String baseDir = roleBaseDirs.getOrDefault(entry.getKey(), "");
                sb.append("  ").append(entry.getKey()).append(":\n");
                sb.append("    voice: ").append(voiceNames.getOrDefault(s.voiceAssetId, s.voiceAssetId)).append("\n");
                if (!baseDir.isEmpty()) {
                    sb.append("    direction: ").append(baseDir).append("\n");
                }
            }
        }
        sb.append("---\n\n");
        for (ScriptSegment seg : scriptSegments) {
            String role = normalizeRoleName(seg.role);
            String baseDir = roleBaseDirs.getOrDefault(role, "");
            String localCue = extractLocalDirection(seg.direction, baseDir);
            sb.append(role);
            if (!localCue.isEmpty()) sb.append("（").append(localCue).append("）");
            else if (!seg.direction.trim().isEmpty() && !seg.direction.trim().equals(baseDir)) sb.append("（").append(seg.direction.trim()).append("）");
            sb.append("：").append(seg.text.trim()).append("\n");
        }
        android.content.ClipboardManager clipboard = (android.content.ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
        if (clipboard != null) {
            clipboard.setPrimaryClip(android.content.ClipData.newPlainText("ShengYu Script", sb.toString()));
            Toast.makeText(this, "已复制标准 .md 多角色脚本", Toast.LENGTH_SHORT).show();
        }
    }

    private void importDialogue() {
        LinearLayout container = new LinearLayout(this);
        container.setOrientation(LinearLayout.VERTICAL);
        int pad = (int) (16 * getResources().getDisplayMetrics().density);
        container.setPadding(pad, pad / 2, pad, 0);

        TextView guide = new TextView(this);
        guide.setText("支持标准 YAML 头部（--- pause / voices ---）、简写（旁白 = 冰糖 | 温暖），以及单句括号覆写（小女孩（压低声音）：台词）。");
        guide.setTextSize(12);
        guide.setTextColor(getColor(R.color.muted));
        container.addView(guide);

        EditText input = new EditText(this);
        input.setHint("---\nvoices:\n  旁白:\n    voice: 冰糖\n    direction: 温暖松弛\n---\n旁白：傍晚的海风吹进来。\n小女孩（压低声音）：快走吧。");
        input.setMinLines(8);
        input.setMaxLines(14);
        input.setGravity(android.view.Gravity.TOP | android.view.Gravity.START);
        input.setTextSize(12);
        container.addView(input);

        AlertDialog dialog = new AlertDialog.Builder(this)
            .setTitle("导入长文本多角色脚本")
            .setView(container)
            .setNeutralButton("填入示例", null)
            .setNegativeButton("追加导入", (d, which) -> applyImportedScript(input.getText().toString(), false))
            .setPositiveButton("覆盖导入", (d, which) -> applyImportedScript(input.getText().toString(), true))
            .create();
        dialog.setOnShowListener(ignored -> dialog.getButton(AlertDialog.BUTTON_NEUTRAL).setOnClickListener(v -> {
            input.setText(SAMPLE_STRUCTURED_SCRIPT);
            input.setSelection(input.getText().length());
        }));
        dialog.show();
    }

    private void applyImportedScript(String raw, boolean replace) {
        List<VoiceCatalog.VoiceOption> voices = allVoiceOptions.isEmpty() ? VoiceCatalog.all(mobileStore, getPreferencesStore()) : allVoiceOptions;
        List<ScriptSegment> parsed = parseStructuredScriptText(raw, voices);
        if (parsed.isEmpty()) {
            Toast.makeText(this, "未解析到有效台词段落", Toast.LENGTH_SHORT).show();
            return;
        }
        if (replace) {
            scriptSegments.clear();
            expandedSegmentIds.clear();
        }
        scriptSegments.addAll(parsed);
        renderScriptSegments();
        scheduleProjectSave();
        Toast.makeText(this, (replace ? "已覆盖导入 " : "已追加导入 ") + parsed.size() + " 段台词", Toast.LENGTH_SHORT).show();
    }

    private void editRole(ScriptSegment template, List<VoiceCatalog.VoiceOption> voices) {
        LinearLayout editor = new LinearLayout(this);
        editor.setOrientation(LinearLayout.VERTICAL);
        Spinner voice = new Spinner(this);
        voice.setAdapter(new ArrayAdapter<>(this, android.R.layout.simple_spinner_dropdown_item, VoiceCatalog.labels(voices)));
        for (int i = 0; i < voices.size(); i++) if (voices.get(i).id.equals(template.voiceAssetId)) voice.setSelection(i);
        EditText direction = new EditText(this);
        direction.setHint("角色导演指令");
        List<String> roleDirections = new ArrayList<>();
        for (ScriptSegment segment : scriptSegments) {
            if (normalizeRoleName(template.role).equals(normalizeRoleName(segment.role))) roleDirections.add(segment.direction);
        }
        String prevBase = inferRoleBaseDirection(roleDirections);
        direction.setText(prevBase);
        editor.addView(voice);
        editor.addView(direction);
        new AlertDialog.Builder(this).setTitle(template.role + " · 角色模板").setView(editor)
            .setNegativeButton("取消", null).setPositiveButton("应用到此角色", (dialog, button) -> {
                int index = voice.getSelectedItemPosition();
                if (index < 0) return;
                String voiceId = voices.get(index).id;
                String instruction = direction.getText().toString().trim();
                String targetRole = normalizeRoleName(template.role);
                String cleanPrevBase = prevBase.trim().replaceAll("[，,。；;]+$", "");
                for (ScriptSegment segment : scriptSegments) {
                    if (!targetRole.equals(normalizeRoleName(segment.role))) continue;
                    String localSuffix = extractLocalDirection(segment.direction, prevBase);
                    String nextDirection = (!localSuffix.isEmpty() && (cleanPrevBase.isEmpty() || segment.direction.trim().startsWith(cleanPrevBase)))
                        ? combineDirections(instruction, localSuffix)
                        : instruction;
                    if (!voiceId.equals(segment.voiceAssetId) || !nextDirection.equals(segment.direction)) {
                        segment.voiceAssetId = voiceId;
                        segment.direction = nextDirection;
                        invalidateSegment(segment);
                    }
                }
                renderScriptSegments();
                scheduleProjectSave();
            }).show();
    }

    private static String normalizeRoleName(String value) {
        if (value == null) return "旁白";
        String trimmed = value.trim();
        return trimmed.isEmpty() ? "旁白" : trimmed;
    }

    private static String combineDirections(String baseDirection, String inlineDirection) {
        String base = baseDirection == null ? "" : baseDirection.trim().replaceAll("[，,。；;]+$", "");
        String inline = inlineDirection == null ? "" : inlineDirection.trim().replaceAll("^[，,。；;]+", "");
        if (!base.isEmpty() && !inline.isEmpty()) return base.contains(inline) ? base : base + "，" + inline;
        return !base.isEmpty() ? base : inline;
    }

    private static String extractLocalDirection(String fullDirection, String baseDirection) {
        String full = fullDirection == null ? "" : fullDirection.trim();
        String base = baseDirection == null ? "" : baseDirection.trim().replaceAll("[，,。；;]+$", "");
        if (base.isEmpty()) return full;
        if (full.equals(base)) return "";
        if (full.startsWith(base)) return full.substring(base.length()).replaceAll("^[，,。；;\\s]+", "").trim();
        return "";
    }

    private static String inferRoleBaseDirection(List<String> directions) {
        List<String> list = new ArrayList<>();
        for (String d : directions) {
            String trimmed = d == null ? "" : d.trim();
            if (!trimmed.isEmpty()) list.add(trimmed);
        }
        if (list.isEmpty()) return "";
        if (list.size() == 1) return list.get(0);
        String prefix = list.get(0);
        for (int i = 1; i < list.size(); i++) {
            String next = list.get(i);
            int k = 0;
            while (k < prefix.length() && k < next.length() && prefix.charAt(k) == next.charAt(k)) k++;
            prefix = prefix.substring(0, k);
            if (prefix.isEmpty()) return "";
        }
        String trimmedPrefix = prefix.replaceAll("[，,。；;\\s]+$", "").trim();
        if (trimmedPrefix.isEmpty()) return "";
        for (String d : list) {
            if (!d.equals(trimmedPrefix) && !d.startsWith(trimmedPrefix + "，") && !d.startsWith(trimmedPrefix + ",")) {
                return "";
            }
        }
        return trimmedPrefix;
    }

    private void invalidateSegment(ScriptSegment segment) {
        segment.generationId = "";
        segment.audioUri = "";
        segment.error = "";
    }

    private void renderScriptSegments() {
        if (segmentsContainer == null) return;
        segmentsContainer.removeAllViews();
        if (segmentsCastContainer != null) segmentsCastContainer.removeAllViews();
        List<String> missing = new ArrayList<>();
        int pending = 0, failed = 0;
        for (int i = 0; i < scriptSegments.size(); i++) {
            ScriptSegment segment = scriptSegments.get(i);
            if (segment.audioUri.isEmpty()) {
                missing.add(Integer.toString(i + 1));
                if (!segment.text.trim().isEmpty()) pending++;
            }
            if (!segment.error.isEmpty()) failed++;
        }
        boolean locked = segmentTaskActive || segmentBatchActive;
        segmentsSplitButton.setEnabled(!locked);
        segmentsAddButton.setEnabled(!locked);
        segmentsImportButton.setEnabled(!locked);
        if (segmentsExportScriptButton != null) segmentsExportScriptButton.setEnabled(!locked && !scriptSegments.isEmpty());
        segmentsPauseSpinner.setEnabled(!locked);
        projectSpinner.setEnabled(!locked);
        projectNewButton.setEnabled(!locked);
        projectDeleteButton.setEnabled(!locked && allProjects.size() > 1);
        segmentsGenerateAllButton.setText(segmentBatchActive ? "停止剩余任务" : "生成未完成（" + pending + "）");
        segmentsGenerateAllButton.setEnabled(segmentBatchActive ? !stopSegmentBatch : !locked && pending > 0);
        segmentsRetryButton.setVisibility(failed > 0 ? View.VISIBLE : View.GONE);
        segmentsRetryButton.setEnabled(!locked);
        segmentsRetryButton.setText("重试失败段（" + failed + "）");
        segmentsMergeButton.setText("拼接与导出");
        segmentsMergeButton.setEnabled(!locked && missing.isEmpty() && scriptSegments.size() >= 2 && scriptSegments.size() <= 100);
        segmentsStatus.setText(!missing.isEmpty() ? "导出前请完成第 " + String.join("、", missing) + " 段。"
            : scriptSegments.size() > 100 ? "一次最多导出 100 段。" : "");
        segmentsEmpty.setVisibility(scriptSegments.isEmpty() ? View.VISIBLE : View.GONE);
        updateSoundstageSubtitle();

        List<VoiceCatalog.VoiceOption> voices = allVoiceOptions.isEmpty() ? VoiceCatalog.all(mobileStore, getPreferencesStore()) : allVoiceOptions;
        String[] voiceLabels = VoiceCatalog.labels(voices);
        Map<String, String> voiceNameMap = new java.util.HashMap<>();
        for (VoiceCatalog.VoiceOption v : voices) voiceNameMap.put(v.id, v.name);

        // Role Cast Bar (single source of truth per role, zero repetition)
        Map<String, ScriptSegment> roleDefaults = new java.util.LinkedHashMap<>();
        Map<String, Integer> roleCounts = new java.util.LinkedHashMap<>();
        Map<String, List<String>> roleDirectionsMap = new java.util.LinkedHashMap<>();
        for (ScriptSegment segment : scriptSegments) {
            if (!segment.role.isEmpty()) {
                String r = normalizeRoleName(segment.role);
                roleDefaults.putIfAbsent(r, segment);
                roleCounts.put(r, roleCounts.getOrDefault(r, 0) + 1);
                roleDirectionsMap.computeIfAbsent(r, k -> new ArrayList<>()).add(segment.direction);
            }
        }
        Map<String, String> roleBaseDirs = new java.util.LinkedHashMap<>();
        for (Map.Entry<String, List<String>> e : roleDirectionsMap.entrySet()) {
            roleBaseDirs.put(e.getKey(), inferRoleBaseDirection(e.getValue()));
        }
        float d = getResources().getDisplayMetrics().density;
        if (segmentsCastContainer != null && !roleDefaults.isEmpty()) {
            TextView castTitle = new TextView(this);
            castTitle.setText("角色音色与导演表（" + roleDefaults.size() + " 个角色 · 点击同步该角色全部台词）");
            castTitle.setTextSize(12);
            castTitle.setTextColor(getColor(R.color.muted));
            castTitle.setPadding(0, 0, 0, (int) (6 * d));
            segmentsCastContainer.addView(castTitle);
            for (Map.Entry<String, ScriptSegment> entry : roleDefaults.entrySet()) {
                String roleKey = entry.getKey();
                ScriptSegment tpl = entry.getValue();
                String baseDir = roleBaseDirs.getOrDefault(roleKey, "");
                LinearLayout castRow = new LinearLayout(this);
                castRow.setOrientation(LinearLayout.VERTICAL);
                castRow.setBackground(roundedSurface(getColor(R.color.surface_muted), getColor(R.color.border), 11));
                int cp = (int) (10 * d);
                castRow.setPadding(cp, cp, cp, cp);
                LinearLayout.LayoutParams clp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
                clp.setMargins(0, 0, 0, (int) (6 * d));
                castRow.setLayoutParams(clp);
                TextView castHead = new TextView(this);
                String vName = voiceNameMap.getOrDefault(tpl.voiceAssetId, "未选音色");
                castHead.setText(roleKey + "  (" + roleCounts.get(roleKey) + " 段)  ·  " + vName);
                castHead.setTextColor(themePrimaryColor());
                castHead.setTextSize(13);
                castHead.setTypeface(null, android.graphics.Typeface.BOLD);
                castRow.addView(castHead);
                TextView castDir = new TextView(this);
                castDir.setText(baseDir.isEmpty() ? "点击配置角色音色与默认导演提示词" : "导演：" + baseDir);
                castDir.setTextColor(getColor(R.color.muted));
                castDir.setTextSize(11);
                castRow.addView(castDir);
                castRow.setEnabled(!locked);
                castRow.setOnClickListener(v -> editRole(tpl, voices));
                segmentsCastContainer.addView(castRow);
            }
        }

        for (int index = 0; index < scriptSegments.size(); index++) {
            final int pos = index;
            final ScriptSegment seg = scriptSegments.get(index);
            final ScriptSegment roleDef = seg.role.isEmpty() ? null : roleDefaults.get(seg.role);
            final boolean hasOverride = roleDef != null && (!seg.voiceAssetId.equals(roleDef.voiceAssetId) || !seg.direction.trim().equals(roleDef.direction.trim()));
            final boolean isExpanded = expandedSegmentIds.contains(seg.id);

            LinearLayout card = new LinearLayout(this);
            card.setOrientation(LinearLayout.VERTICAL);
            card.setBackgroundResource(R.drawable.card_background);
            int pad = (int) (12 * d);
            card.setPadding(pad, pad, pad, pad);
            LinearLayout.LayoutParams cardLp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            cardLp.setMargins(0, 0, 0, pad);
            card.setLayoutParams(cardLp);

            LinearLayout header = new LinearLayout(this);
            header.setOrientation(LinearLayout.HORIZONTAL);
            header.setGravity(android.view.Gravity.CENTER_VERTICAL);
            TextView badge = new TextView(this);
            String segVoiceName = voiceNameMap.getOrDefault(seg.voiceAssetId, "未选音色");
            badge.setText("#" + (index + 1) + (seg.role.isEmpty() ? "" : " · " + seg.role) + " · " + segVoiceName + (hasOverride ? " [覆写]" : ""));
            badge.setTextColor(themePrimaryColor());
            badge.setTextSize(12);
            badge.setTypeface(null, android.graphics.Typeface.BOLD);
            header.addView(badge, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

            Button tune = new Button(this);
            tune.setText(isExpanded ? "收起" : "微调");
            tune.setTextSize(11);
            tune.setAllCaps(false);
            tune.setMinWidth(0);
            tune.setMinimumWidth(0);
            tune.setPadding((int) (8 * d), 4, (int) (8 * d), 4);
            tune.setEnabled(!locked);
            tune.setOnClickListener(v -> {
                if (expandedSegmentIds.contains(seg.id)) expandedSegmentIds.remove(seg.id);
                else expandedSegmentIds.add(seg.id);
                renderScriptSegments();
            });
            Button up = new Button(this); up.setText("↑"); up.setMinWidth(0); up.setMinimumWidth(0); up.setPadding(12, 4, 12, 4); up.setEnabled(!locked && pos > 0);
            up.setOnClickListener(v -> { ScriptSegment moved = scriptSegments.remove(pos); scriptSegments.add(pos - 1, moved); renderScriptSegments(); scheduleProjectSave(); });
            Button down = new Button(this); down.setText("↓"); down.setMinWidth(0); down.setMinimumWidth(0); down.setPadding(12, 4, 12, 4); down.setEnabled(!locked && pos < scriptSegments.size() - 1);
            down.setOnClickListener(v -> { ScriptSegment moved = scriptSegments.remove(pos); scriptSegments.add(pos + 1, moved); renderScriptSegments(); scheduleProjectSave(); });
            Button del = new Button(this); del.setText("×"); del.setEnabled(!locked); del.setMinWidth(0); del.setMinimumWidth(0); del.setPadding(12, 4, 12, 4); del.setTextColor(getColor(R.color.error));
            del.setOnClickListener(v -> { scriptSegments.remove(pos); expandedSegmentIds.remove(seg.id); renderScriptSegments(); scheduleProjectSave(); });
            header.addView(tune); header.addView(up); header.addView(down); header.addView(del);
            card.addView(header);

            final Button genBtn = new Button(this);
            final Button playBtn = new Button(this);
            final Runnable onSegmentInvalidated = () -> {
                invalidateSegment(seg);
                genBtn.setText("生成本段");
                playBtn.setVisibility(View.GONE);
                if (segmentsMergeButton != null) segmentsMergeButton.setEnabled(false);
                if (segmentsGenerateAllButton != null) segmentsGenerateAllButton.setEnabled(!locked);
            };
            if (isExpanded) {
                LinearLayout overrideBox = new LinearLayout(this);
                overrideBox.setOrientation(LinearLayout.VERTICAL);
                overrideBox.setBackground(roundedSurface(getColor(R.color.surface_muted), getColor(R.color.border), 9));
                int op = (int) (8 * d);
                overrideBox.setPadding(op, op, op, op);
                LinearLayout.LayoutParams olp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
                olp.setMargins(0, (int) (6 * d), 0, (int) (6 * d));
                overrideBox.setLayoutParams(olp);

                Spinner voicePick = new Spinner(this);
                String[] labelsWithPlaceholder = new String[voiceLabels.length + 1];
                labelsWithPlaceholder[0] = "请选择音色";
                System.arraycopy(voiceLabels, 0, labelsWithPlaceholder, 1, voiceLabels.length);
                voicePick.setAdapter(new ArrayAdapter<>(this, android.R.layout.simple_spinner_dropdown_item, labelsWithPlaceholder));
                int selVoice = 0;
                for (int v = 0; v < voices.size(); v++) if (voices.get(v).id.equals(seg.voiceAssetId)) { selVoice = v + 1; break; }
                voicePick.setSelection(selVoice);
                voicePick.setEnabled(!locked);
                voicePick.setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener() {
                    @Override public void onItemSelected(android.widget.AdapterView<?> p, View v, int i, long id) {
                        if (!locked && i > 0 && i <= voices.size() && !voices.get(i - 1).id.equals(seg.voiceAssetId)) {
                            seg.voiceAssetId = voices.get(i - 1).id; onSegmentInvalidated.run(); scheduleProjectSave();
                        }
                    }
                    @Override public void onNothingSelected(android.widget.AdapterView<?> p) {}
                });
                overrideBox.addView(voicePick, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

                EditText dirInput = new EditText(this);
                dirInput.setHint("单句导演提示词覆写（留空则继承角色默认）");
                dirInput.setText(seg.direction);
                dirInput.setEnabled(!locked);
                dirInput.setTextSize(12);
                dirInput.addTextChangedListener(simpleWatcher(() -> {
                    String val = dirInput.getText().toString();
                    if (!val.equals(seg.direction)) { seg.direction = val; onSegmentInvalidated.run(); scheduleProjectSave(); }
                }));
                overrideBox.addView(dirInput, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
                card.addView(overrideBox);
            }

            EditText bodyInput = new EditText(this);
            bodyInput.setHint("输入第 " + (index + 1) + " 段文本");
            bodyInput.setText(seg.text);
            bodyInput.setEnabled(!locked);
            bodyInput.setMinLines(2);
            bodyInput.setTextSize(13);
            bodyInput.addTextChangedListener(simpleWatcher(() -> {
                String val = bodyInput.getText().toString();
                if (!val.equals(seg.text)) { seg.text = val; onSegmentInvalidated.run(); scheduleProjectSave(); }
            }));
            card.addView(bodyInput, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

            LinearLayout foot = new LinearLayout(this);
            foot.setOrientation(LinearLayout.HORIZONTAL);
            genBtn.setText(seg.audioUri.isEmpty() ? "生成本段" : "重新生成");
            genBtn.setAllCaps(false);
            genBtn.setEnabled(!locked);
            genBtn.setOnClickListener(v -> generateSegmentAsync(seg, null));
            foot.addView(genBtn, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
            playBtn.setText("试听本段");
            playBtn.setAllCaps(false);
            playBtn.setVisibility(seg.audioUri.isEmpty() ? View.GONE : View.VISIBLE);
            playBtn.setOnClickListener(v -> { if (!seg.audioUri.isEmpty()) startPlayback(Uri.parse(seg.audioUri)); });
            foot.addView(playBtn, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
            if (!seg.error.isEmpty()) {
                TextView error = new TextView(this);
                error.setText(seg.error);
                error.setTextColor(getColor(R.color.error));
                card.addView(error);
            }
            card.addView(foot);
            segmentsContainer.addView(card);
        }
    }

    private VoiceCatalog.VoiceOption findVoiceById(String id) {
        for (VoiceCatalog.VoiceOption v : VoiceCatalog.all(mobileStore, getPreferencesStore())) if (v.id.equals(id)) return v;
        return null;
    }

    private void generateSegmentAsync(ScriptSegment seg, Runnable onDone) {
        if (segmentTaskActive) return;
        VoiceCatalog.VoiceOption voice = findVoiceById(seg.voiceAssetId);
        if (voice == null || seg.text.trim().isEmpty()) {
            seg.error = "请为该段选择音色并填写文本";
            renderScriptSegments();
            setStatus(seg.error, true);
            if (onDone != null) handler.post(onDone);
            return;
        }
        final String key, base;
        try { key = saveSettings(); base = normalizeBaseUrl(); } catch (Exception e) { seg.error = errorMessage(e); renderScriptSegments(); setStatus(seg.error, true); if (onDone != null) handler.post(onDone); return; }
        final long startedAt = System.currentTimeMillis();
        final String projectId = currentProject == null ? "" : currentProject.id;
        segmentTaskActive = true;
        seg.error = "";
        renderScriptSegments();
        setBusy(true, segmentBatchActive ? null : "正在生成分段音频…");
        executor.execute(() -> {
            try {
                JSONObject payload = buildPayloadForVoice(voice, seg.text.trim(), seg.direction.trim(), "wav");
                HttpResult result = requestWithRetry(base + "/chat/completions", key, payload.toString());
                if (result.code < 200 || result.code >= 300) throw new IOException(friendlyError(result.code));
                JSONObject body = new JSONObject(result.body);
                byte[] audio = Base64.decode(body.getJSONArray("choices").getJSONObject(0).getJSONObject("message").getJSONObject("audio").getString("data"), Base64.DEFAULT);
                Uri saved = saveAudio(audio, "wav", voice.name, seg.text.trim());
                MobileStore.Generation rec = new MobileStore.Generation();
                rec.id = java.util.UUID.randomUUID().toString();
                rec.projectId = projectId;
                rec.uri = saved.toString();
                rec.fileName = displayName(saved);
                rec.text = seg.text.trim();
                rec.direction = seg.direction.trim();
                rec.voiceId = voice.id;
                rec.voiceName = voice.name;
                rec.mode = voice.kind;
                rec.source = voice.origin;
                rec.model = modelForVoice(voice);
                rec.format = "wav";
                rec.status = "completed";
                rec.size = audio.length;
                rec.elapsedMs = System.currentTimeMillis() - startedAt;
                rec.durationMs = audioDuration(saved);
                rec.createdAt = startedAt;
                safeAddGeneration(rec);
                runIfAlive(() -> {
                    segmentTaskActive = false;
                    seg.generationId = rec.id;
                    seg.audioUri = saved.toString();
                    renderScriptSegments();
                    scheduleProjectSave();
                    loadRecentVersions();
                    setStatus("分段音频已生成。", false);
                    notifyGenerationDone("声屿 · 分段音频已完成", "音频已保存，可返回试听或拼接。");
                    setBusy(false, null);
                    if (onDone != null) onDone.run();
                });
            } catch (Exception error) {
                runIfAlive(() -> {
                    segmentTaskActive = false;
                    seg.error = errorMessage(error);
                    renderScriptSegments();
                    setStatus(seg.error, true);
                    setBusy(false, null);
                    if (onDone != null) onDone.run();
                });
            }
        });
    }

    private void generateAllPendingSegments(boolean failedOnly) {
        if (segmentTaskActive || segmentBatchActive) return;
        List<ScriptSegment> pending = new ArrayList<>();
        for (ScriptSegment seg : scriptSegments) {
            if (!seg.text.trim().isEmpty() && (failedOnly ? !seg.error.isEmpty() : seg.audioUri.isEmpty())) pending.add(seg);
        }
        if (pending.isEmpty()) return;
        segmentBatchActive = true;
        stopSegmentBatch = false;
        runSegmentQueue(pending, 0);
    }

    private void runSegmentQueue(List<ScriptSegment> queue, int index) {
        if (activityDestroyed) {
            segmentBatchActive = false;
            return;
        }
        if (index >= queue.size() || stopSegmentBatch) {
            int failed = 0;
            for (int i = 0; i < index; i++) if (!queue.get(i).error.isEmpty()) failed++;
            segmentBatchActive = false;
            renderScriptSegments();
            setStatus("成功 " + (index - failed) + " 段，失败 " + failed + " 段，未处理 " + (queue.size() - index) + " 段。", failed > 0);
            return;
        }
        ScriptSegment segment = queue.get(index);
        setStatus("正在处理 " + (index + 1) + " / " + queue.size() + " · 脚本第 " + (scriptSegments.indexOf(segment) + 1) + " 段", false);
        generateSegmentAsync(segment, () -> runSegmentQueue(queue, index + 1));
    }

    private void chooseSegmentExport() {
        new AlertDialog.Builder(this).setTitle("拼接与导出")
            .setItems(new String[]{"WAV 音频", "MP3 音频", "SRT 字幕"},
                (dialog, index) -> mergeAllSegments(new String[]{"wav", "mp3", "srt"}[index])).show();
    }

    private void mergeAllSegments(String format) {
        List<ScriptSegment> ready = new ArrayList<>();
        for (ScriptSegment seg : scriptSegments) if (!seg.audioUri.isEmpty()) ready.add(seg);
        if (ready.size() < 2 || ready.size() > 100 || ready.size() != scriptSegments.size() || segmentTaskActive || segmentBatchActive) return;
        final String projectId = currentProject == null ? "" : currentProject.id;
        final String title = (currentProject != null && !currentProject.title.isEmpty() ? currentProject.title : "多段拼接") + " · 拼接";
        segmentTaskActive = true;
        renderScriptSegments();
        final long startedAt = System.currentTimeMillis();
        setBusy(true, "正在拼接多段音频…");
        executor.execute(() -> {
            try {
                List<WavMerger.SegmentBytes> parts = new ArrayList<>();
                List<String> texts = new ArrayList<>();
                long inputBytes = 0;
                for (int index = 0; index < ready.size(); index++) {
                    ScriptSegment seg = ready.get(index);
                    long remainingBudget = WavMerger.MAX_MERGED_AUDIO_BYTES - inputBytes;
                    if (remainingBudget <= 0) throw new IOException("所选音频超过 160 MB，请分批导出。");
                    byte[] bytes;
                    try { bytes = readRawUri(Uri.parse(seg.audioUri), remainingBudget); }
                    catch (IOException error) {
                        if (error.getMessage() != null && error.getMessage().contains("160 MB")) throw error;
                        throw new IOException("第 " + (index + 1) + " 段音频文件已缺失，请重新生成该段。", error);
                    } catch (Exception error) { throw new IOException("第 " + (index + 1) + " 段音频文件已缺失，请重新生成该段。", error); }
                    inputBytes += bytes.length;
                    parts.add(new WavMerger.SegmentBytes(bytes, seg.pauseMs));
                    texts.add(seg.text.trim());
                }
                WavMerger.Result mixed = WavMerger.merge(parts, 24000);
                if ("srt".equals(format)) {
                    byte[] subtitles = mixed.subtitles(texts);
                    runIfAlive(() -> {
                        segmentTaskActive = false;
                        setBusy(false, null);
                        renderScriptSegments();
                        pendingSubtitles = subtitles;
                        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                        intent.addCategory(Intent.CATEGORY_OPENABLE);
                        intent.setType("application/x-subrip");
                        intent.putExtra(Intent.EXTRA_TITLE, title.replace('/', '_') + ".srt");
                        startActivityForResult(intent, EXPORT_SUBTITLES_REQUEST);
                    });
                    return;
                }
                byte[] merged = "mp3".equals(format) ? Mp3Export.encode(mixed.wav, 24000) : mixed.wav;
                String combined = String.join("\n\n", texts);
                Uri saved = saveAudio(merged, format, title, combined);
                MobileStore.Generation rec = new MobileStore.Generation();
                rec.id = java.util.UUID.randomUUID().toString();
                rec.projectId = projectId;
                rec.uri = saved.toString();
                rec.fileName = displayName(saved);
                rec.text = combined;
                rec.direction = "多段脚本拼接：共 " + ready.size() + " 段";
                rec.voiceId = "merged";
                rec.voiceName = title;
                rec.mode = "preset";
                rec.source = "user";
                rec.model = "mimo-v2.5-tts-merge";
                rec.format = format;
                rec.status = "completed";
                rec.size = merged.length;
                rec.elapsedMs = System.currentTimeMillis() - startedAt;
                rec.durationMs = (mixed.wav.length - 44L) * 1000 / 48000;
                rec.createdAt = startedAt;
                safeAddGeneration(rec);
                runIfAlive(() -> {
                    currentAudioUri = saved;
                    segmentTaskActive = false;
                    setBusy(false, null);
                    renderScriptSegments();
                    showResult(saved, format, merged.length);
                    setStatus("已将 " + ready.size() + " 段音频拼接为 " + format.toUpperCase(Locale.ROOT) + "。", false);
                    requestDownload(saved, format, rec.fileName);
                    loadRecentVersions();
                });
            } catch (Exception error) {
                runIfAlive(() -> { segmentTaskActive = false; setBusy(false, null); renderScriptSegments(); setStatus(errorMessage(error), true); });
            }
        });
    }

    private byte[] readRawUri(Uri uri, long maxBytes) throws IOException {
        try (InputStream in = getContentResolver().openInputStream(uri); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            if (in == null) throw new IOException("无法读取分段音频文件。");
            byte[] buf = new byte[8192]; int r; long total = 0;
            while ((r = in.read(buf)) >= 0) {
                total += r;
                if (total > maxBytes) throw new IOException("所选音频超过 160 MB，请分批导出。");
                out.write(buf, 0, r);
            }
            return out.toByteArray();
        }
    }

    private void seedDesignForm(){
        designAgeInput.setText("二十多岁");designGenderInput.setText("女性");designTextureInput.setText("清澈、带一点空气感");designEmotionInput.setText("亲切而笃定");designPaceInput.setText("舒缓自然");designRoleInput.setText("深夜电台主播");composeDesignPrompt();
    }

    private void composeDesignPrompt(){
        if(designAgeInput==null)return;
        String prompt=designAgeInput.getText()+"的"+designGenderInput.getText()+"声音，"+designTextureInput.getText()+"；说话"+designEmotionInput.getText()+"，节奏"+designPaceInput.getText()+"，像一位"+designRoleInput.getText()+"。";
        descriptionInput.setText(prompt);validateDesignPrompt();
    }

    private void validateDesignPrompt(){
        if(descriptionInput==null)return;boolean invalid=descriptionInput.getText().toString().matches("(?s).*(混响|回声|EQ|压缩).*?");designWarning.setVisibility(invalid?View.VISIBLE:View.GONE);previewDesignButton.setEnabled(!invalid&&!descriptionInput.getText().toString().trim().isEmpty());saveDesignButton.setEnabled(!invalid&&!descriptionInput.getText().toString().trim().isEmpty());
    }

    private String modeName(int id){return id==R.id.mode_design?"design":id==R.id.mode_clone?"clone":"preset";}

    private void refreshStudioVoices(String preferId){
        String previous=preferId!=null?preferId:selectedVoiceOption==null?"":selectedVoiceOption.id;
        allVoiceOptions=VoiceCatalog.all(mobileStore,getPreferencesStore());filteredVoiceOptions=new ArrayList<>();
        String query=studioVoiceSearch.getText().toString().trim().toLowerCase(Locale.ROOT);int origin=studioOriginFilter.getSelectedItemPosition();int language=studioLanguageFilter.getSelectedItemPosition();int gender=studioGenderFilter.getSelectedItemPosition();
        Set<String> recent=getPreferencesStore().getStringSet("recent_voice_ids",new LinkedHashSet<>());
        for(VoiceCatalog.VoiceOption voice:allVoiceOptions){
            boolean originMatch=origin==0||(origin==1&&"official".equals(voice.origin))||(origin==2&&"builtin".equals(voice.origin))||(origin==3&&"user".equals(voice.origin))||(origin==4&&recent.contains(voice.id));
            boolean languageMatch=language==0||(language==1&&"zh".equals(voice.language))||(language==2&&"en".equals(voice.language));
            boolean genderMatch=gender==0||(gender==1&&"female".equals(voice.gender))||(gender==2&&"male".equals(voice.gender))||(gender==3&&"neutral".equals(voice.gender));
            boolean queryMatch=query.isEmpty()||(voice.name+voice.description+voice.tags).toLowerCase(Locale.ROOT).contains(query);
            if(originMatch&&languageMatch&&genderMatch&&queryMatch)filteredVoiceOptions.add(voice);
        }
        voiceSpinner.setAdapter(new ArrayAdapter<>(this,android.R.layout.simple_spinner_dropdown_item,VoiceCatalog.labels(filteredVoiceOptions)));
        int selected=0;for(int i=0;i<filteredVoiceOptions.size();i++)if(filteredVoiceOptions.get(i).id.equals(previous)){selected=i;break;}
        if(!filteredVoiceOptions.isEmpty()){voiceSpinner.setSelection(selected);selectedVoiceOption=filteredVoiceOptions.get(selected);}else selectedVoiceOption=null;showSelectedVoice();
    }

    private void showSelectedVoice(){
        if(selectedVoiceOption==null){selectedVoiceMeta.setText("没有找到匹配的音色");previewVoiceButton.setEnabled(false);if(singingTagButton!=null)singingTagButton.setVisibility(View.GONE);return;}
        List<String> tags=VoiceCatalog.tags(selectedVoiceOption);String capabilities=(selectedVoiceOption.streaming?"低延迟试听":"完整生成试听")+" · 导演指令 · 细粒度标签"+(selectedVoiceOption.singing?" · 唱歌":"");
        selectedVoiceMeta.setText(selectedVoiceOption.typeLabel()+" · "+("en".equals(selectedVoiceOption.language)?"English":"中文")+"\n"+selectedVoiceOption.description+"\n"+String.join(" / ",tags)+"\n"+capabilities);previewVoiceButton.setText(selectedVoiceOption.previewUri.isEmpty()&&!("clone".equals(selectedVoiceOption.kind)&&!selectedVoiceOption.sampleUri.isEmpty())?R.string.generate_and_play_preview:R.string.play_preview);previewVoiceButton.setEnabled(true);if(singingTagButton!=null)singingTagButton.setVisibility(selectedVoiceOption.singing?View.VISIBLE:View.GONE);
        updateSoundstageSubtitle();
    }

    private void rememberVoice(String id){LinkedHashSet<String> next=new LinkedHashSet<>();next.add(id);next.addAll(getPreferencesStore().getStringSet("recent_voice_ids",new LinkedHashSet<>()));while(next.size()>8){String last="";for(String value:next)last=value;next.remove(last);}getPreferencesStore().edit().putStringSet("recent_voice_ids",next).apply();}

    private void chooseVoice(String id){
        modeGroup.check(R.id.mode_preset);studioOriginFilter.setSelection(0);studioLanguageFilter.setSelection(0);studioGenderFilter.setSelection(0);studioVoiceSearch.setText("");refreshStudioVoices(id);rememberVoice(id);switchPage(studioScroll,(Button)findViewById(R.id.nav_create));studioScroll.smoothScrollTo(0,0);setStatus("音色已就位，现在可以开始合成。",false);
    }

    private void saveDesignVoice(){
        String description=descriptionInput.getText().toString().trim();if(description.isEmpty()||designWarning.getVisibility()==View.VISIBLE){Toast.makeText(this,"请先填写有效的音色描述",Toast.LENGTH_SHORT).show();return;}
        for(MobileStore.Voice existing:mobileStore.listVoices())if("design".equals(existing.kind)&&description.equals(existing.value)){Toast.makeText(this,"相同的音色内容和提示词已经保存，无需重复创建。",Toast.LENGTH_LONG).show();return;}
        String customTags = designTagsInput != null ? normalizeTagCsv(designTagsInput.getText().toString()) : "";
        String fallbackTags = normalizeTagCsv(designTextureInput.getText()+","+designEmotionInput.getText()+","+designPaceInput.getText());
        MobileStore.Voice voice=new MobileStore.Voice();voice.id="design:"+java.util.UUID.randomUUID();voice.kind="design";voice.origin="user";voice.name=designRoleInput.getText().toString().trim().isEmpty()?"未命名音色":designRoleInput.getText().toString().trim();voice.description=description;voice.value=description;voice.language="zh";voice.gender=genderValue(designGenderInput.getText().toString());voice.tags=customTags.isEmpty()?fallbackTags:customTags;voice.previewText=VoiceCatalog.CN_PREVIEW;voice.createdAt=System.currentTimeMillis();mobileStore.saveVoice(voice);refreshStudioVoices(voice.id);Toast.makeText(this,"设计音色已成功保存到音色库。",Toast.LENGTH_SHORT).show();
    }

    private String genderValue(String value){String v=value.toLowerCase(Locale.ROOT);return v.contains("女")||v.contains("female")?"female":v.contains("男")||v.contains("male")?"male":"neutral";}

    private void saveCloneVoice(){
        final String name=cloneNameInput.getText().toString().trim();
        final Uri sampleUri=cloneSampleUri;
        if(sampleUri==null||name.isEmpty()||!consentCheck.isChecked()){Toast.makeText(this,"请准备样本、填写名称并确认授权",Toast.LENGTH_SHORT).show();return;}
        final String note=cloneNoteInput.getText().toString().trim();
        final String previewText=clonePreviewTextInput.getText().toString().trim();
        final String customTags=cloneTagsInput!=null?normalizeTagCsv(cloneTagsInput.getText().toString()):"";
        saveCloneButton.setEnabled(false);
        setStatus("正在校验并保存克隆音色…",false);
        executor.execute(()->{
            try{
                String fingerprint=sampleFingerprint(sampleUri,name,note,previewText);
                for(MobileStore.Voice existing:mobileStore.listVoices())if("clone".equals(existing.kind)&&fingerprint.equals(existing.value)){
                    runIfAlive(()->{saveCloneButton.setEnabled(true);Toast.makeText(this,"相同的声音样本、内容和提示词已经保存，无需重复创建。",Toast.LENGTH_LONG).show();setStatus("该克隆音色已存在。",false);});
                    return;
                }
                Uri privateUri=copyUriToPrivate(sampleUri,"voices",name);
                MobileStore.Voice voice=new MobileStore.Voice();voice.id="clone:"+java.util.UUID.randomUUID();voice.kind="clone";voice.origin="user";voice.name=name;voice.description=note;voice.value=fingerprint;voice.sampleUri=privateUri.toString();voice.language="zh";voice.gender="neutral";voice.tags=customTags;voice.previewText=previewText;voice.authorized=true;voice.createdAt=System.currentTimeMillis();
                if(!activityDestroyed)mobileStore.saveVoice(voice);
                runIfAlive(()->{
                    saveCloneButton.setEnabled(true);
                    refreshStudioVoices(voice.id);cloneSampleUri=null;cloneNameInput.setText("");cloneNoteInput.setText("");if(cloneTagsInput!=null)cloneTagsInput.setText("");clonePreviewTextInput.setText(VoiceCatalog.CN_PREVIEW);consentCheck.setChecked(false);sampleName.setText(R.string.no_sample);updateCloneActions();Toast.makeText(this,"克隆音色已成功保存到音色库。",Toast.LENGTH_SHORT).show();setStatus("克隆音色已保存。",false);
                });
            }catch(Exception error){
                runIfAlive(()->{saveCloneButton.setEnabled(true);Toast.makeText(this,errorMessage(error),Toast.LENGTH_LONG).show();setStatus(errorMessage(error),true);});
            }
        });
    }

    private Uri copyUriToPrivate(Uri source,String folder,String name)throws Exception{
        File dir=new File(getFilesDir(),folder);if(!dir.exists()&&!dir.mkdirs())throw new IOException("无法创建本机音色目录。");byte[] bytes=readAllBytes(source);if(!isWav(bytes)&&!isMp3(bytes))throw new IllegalArgumentException("克隆样本仅支持真实的 MP3 或 WAV 文件。");String extension=isWav(bytes)?".wav":".mp3";File file=new File(dir,safeName(name)+"-"+System.currentTimeMillis()+extension);try(OutputStream output=new java.io.FileOutputStream(file)){output.write(bytes);}return Uri.fromFile(file);
    }

    private String safeName(String name){
        if (name == null) return "voice";
        String value = name.replaceAll("[^\\p{L}\\p{N}._-]+", "-").replaceAll("^\\.+|\\.+$", "");
        if (value.length() > 64) value = value.substring(0, 64);
        if (value.isEmpty() || ".".equals(value) || "..".equals(value)) return "voice";
        return value;
    }
    private String sampleFingerprint(Uri uri,String name,String note,String preview)throws Exception{MessageDigest digest=MessageDigest.getInstance("SHA-256");digest.update(readAllBytes(uri));digest.update(("\n"+name+"\n"+note+"\n"+preview).getBytes(StandardCharsets.UTF_8));StringBuilder out=new StringBuilder();for(byte value:digest.digest())out.append(String.format(Locale.ROOT,"%02x",value));return out.toString();}

    private void previewSelectedVoice(){if(selectedVoiceOption!=null)previewVoice(selectedVoiceOption,selectedVoiceOption.previewText);}
    private void previewDesign(){VoiceCatalog.VoiceOption voice=new VoiceCatalog.VoiceOption();voice.id="draft-design";voice.kind="design";voice.origin="user";voice.name=designRoleInput.getText().toString();voice.description=descriptionInput.getText().toString();voice.value=voice.description;voice.previewText=VoiceCatalog.CN_PREVIEW;previewVoice(voice,VoiceCatalog.CN_PREVIEW);}
    private void previewClone(){String text=clonePreviewTextInput.getText().toString().trim();if(cloneSampleUri==null||!consentCheck.isChecked()||text.isEmpty()){Toast.makeText(this,"请准备样本、填写试听文案并确认授权",Toast.LENGTH_SHORT).show();return;}stopAllPlayback();setStatus("正在准备克隆音色试听…",false);VoiceCatalog.VoiceOption voice=new VoiceCatalog.VoiceOption();voice.id="draft-clone";voice.kind="clone";voice.origin="user";voice.name=cloneNameInput.getText().toString();voice.sampleUri=cloneSampleUri.toString();requestVoiceAudio(voice,text,"","wav",true,false);}

    private void previewVoice(VoiceCatalog.VoiceOption voice,String text){
        if(!voice.previewUri.isEmpty()){startPlayback(Uri.parse(voice.previewUri));return;}requestVoiceAudio(voice,text.isEmpty()?VoiceCatalog.CN_PREVIEW:text,"","wav",true,false);
    }

    private void toggleRecording(){
        if(wavRecorder!=null&&wavRecorder.isRecording()){
            final WavRecorder active=wavRecorder;
            wavRecorder=null;
            stopRecordTimer();
            recordSampleButton.setEnabled(false);
            recordSampleButton.setText("正在完成录音…");
            executor.execute(()->{
                try{
                    File file=active.stop();
                    runIfAlive(()->{
                        recordSampleButton.setEnabled(true);
                        recordSampleButton.setText(R.string.start_recording);
                        if(file!=null)prepareCloneSample(Uri.fromFile(file),file.getName());
                    });
                }catch(Exception error){
                    runIfAlive(()->{
                        recordSampleButton.setEnabled(true);
                        recordSampleButton.setText(R.string.start_recording);
                        Toast.makeText(this,errorMessage(error),Toast.LENGTH_LONG).show();
                    });
                }
            });
            return;
        }
        if(checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED){requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},RECORD_AUDIO_REQUEST);return;}
        try{cloneSampleUri=null;updateCloneActions();wavRecorder=new WavRecorder(this);File target=new File(getCacheDir(),"我的录音-"+System.currentTimeMillis()+".wav");wavRecorder.start(target);recordSampleButton.setText(R.string.stop_recording);sampleName.setText("正在录音，请保持环境安静");startRecordTimer();}catch(Exception error){Toast.makeText(this,errorMessage(error),Toast.LENGTH_LONG).show();}
    }

    // 录音计时：每秒把秒数更新到按钮文案；长按录音按钮可取消并丢弃本次录音。
    private long recordStartedAt;
    private final Runnable recordTimerTick=new Runnable(){
        @Override public void run(){
            if(wavRecorder==null||!wavRecorder.isRecording())return;
            long seconds=(System.currentTimeMillis()-recordStartedAt)/1000;
            recordSampleButton.setText(String.format(Locale.getDefault(),"停止录音 · %d:%02d",seconds/60,seconds%60));
            handler.postDelayed(this,1000);
        }
    };
    private void startRecordTimer(){recordStartedAt=System.currentTimeMillis();handler.removeCallbacks(recordTimerTick);handler.postDelayed(recordTimerTick,1000);}
    private void stopRecordTimer(){handler.removeCallbacks(recordTimerTick);}

    private void cancelRecording(){
        if(wavRecorder==null||!wavRecorder.isRecording())return;
        final WavRecorder active=wavRecorder;
        wavRecorder=null;
        stopRecordTimer();
        recordSampleButton.setEnabled(false);
        recordSampleButton.setText(R.string.start_recording);sampleName.setText(R.string.no_sample);setStatus("录音已取消，样本未保存。",false);
        executor.execute(()->{
            try{active.stop();}catch(Exception ignored){}
            finally{runIfAlive(()->recordSampleButton.setEnabled(true));}
        });
    }

    private void updateCloneActions(){if(previewCloneButton!=null)previewCloneButton.setEnabled(cloneSampleUri!=null&&consentCheck.isChecked()&&!clonePreviewTextInput.getText().toString().trim().isEmpty());}

    private void prepareCloneSample(Uri source,String originalName){
        cloneSampleUri=null;updateCloneActions();sampleName.setText("正在分析并裁剪首尾静音…");setStatus("正在分析并裁剪首尾静音…",false);executor.execute(()->{try{String base=(originalName==null?"音色样本":originalName).replaceFirst("\\.[^.]+$","");File target=new File(getCacheDir(),safeName(base)+"-normalized-"+System.currentTimeMillis()+".wav");AudioNormalizer.Result result=AudioNormalizer.normalize(this,source,target);if(((result.bytes+2L)/3L)*4L>MAX_CLONE_BASE64_BYTES)throw new IllegalArgumentException("处理后的 Base64 仍超过 10 MB，请缩短样本。");runIfAlive(()->{cloneSampleUri=result.uri;sampleName.setText(base+".wav · "+String.format(Locale.getDefault(),"%.1f 秒 · ",result.durationMs/1000f)+formatFileSize(result.bytes)+" · 已裁剪静音");if(cloneNameInput.getText().toString().trim().isEmpty())cloneNameInput.setText(base);setStatus("样本已就绪。",false);updateCloneActions();});}catch(Exception error){runIfAlive(()->{cloneSampleUri=null;sampleName.setText(R.string.no_sample);setStatus(errorMessage(error),true);updateCloneActions();});}});
    }

    @Override public void onRequestPermissionsResult(int requestCode,String[] permissions,int[] grantResults){super.onRequestPermissionsResult(requestCode,permissions,grantResults);if(requestCode==RECORD_AUDIO_REQUEST){if(grantResults.length>0&&grantResults[0]==PackageManager.PERMISSION_GRANTED)toggleRecording();else Toast.makeText(this,"需要麦克风权限才能直接录音",Toast.LENGTH_LONG).show();}}

    private void insertTag(String tag) {
        String token = "[" + tag + "]";
        String text = textInput.getText().toString();
        int rawStart = textInput.getSelectionStart();
        int rawEnd = textInput.getSelectionEnd();
        int start;
        int end;
        if (rawStart < 0 || rawEnd < 0) {
            start = text.length();
            end = text.length();
        } else {
            start = Math.max(0, Math.min(text.length(), Math.min(rawStart, rawEnd)));
            end = Math.max(0, Math.min(text.length(), Math.max(rawStart, rawEnd)));
        }
        textInput.setText(text.substring(0, start) + token + text.substring(end));
        textInput.setSelection(start + token.length());
    }
    
    private void saveCurrentPageState() {
        if (currentPage == studioScroll) {
            studioScrollY = studioScroll.getScrollY();
        } else if (currentPage == libraryScroll) {
            libraryScrollY = libraryScroll.getScrollY();
            librarySearchText = librarySearch.getText().toString();
            libraryFilterPosition = libraryFilter.getSelectedItemPosition();
        } else if (currentPage == historyScroll) {
            historyScrollY = historyScroll.getScrollY();
            historySearchText = historySearch.getText().toString();
            historyViewGroupId = historyViewGroup.getCheckedRadioButtonId();
            historyModeFilterPosition = historyModeFilter.getSelectedItemPosition();
            historySourceFilterPosition = historySourceFilter.getSelectedItemPosition();
            historyStatusFilterPosition = historyStatusFilter.getSelectedItemPosition();
        } else if (currentPage == workspaceScroll) {
            workspaceScrollY = workspaceScroll.getScrollY();
        } else if (currentPage == settingsScroll) {
            settingsScrollY = settingsScroll.getScrollY();
        }
    }

    private void restorePageState(View targetPage) {
        if (targetPage == studioScroll) {
            studioScroll.post(() -> studioScroll.scrollTo(0, studioScrollY));
        } else if (targetPage == libraryScroll) {
            if (!librarySearchText.equals(librarySearch.getText().toString())) {
                librarySearch.setText(librarySearchText);
            }
            if (libraryFilterPosition != libraryFilter.getSelectedItemPosition()) {
                libraryFilter.setSelection(libraryFilterPosition);
            }
            loadLibraryPage();
            libraryScroll.post(() -> libraryScroll.scrollTo(0, libraryScrollY));
        } else if (targetPage == historyScroll) {
            if (!historySearchText.equals(historySearch.getText().toString())) {
                historySearch.setText(historySearchText);
            }
            if (historyViewGroupId != -1 && historyViewGroupId != historyViewGroup.getCheckedRadioButtonId()) {
                historyViewGroup.check(historyViewGroupId);
            }
            if (historyModeFilterPosition != historyModeFilter.getSelectedItemPosition()) {
                historyModeFilter.setSelection(historyModeFilterPosition);
            }
            if (historySourceFilterPosition != historySourceFilter.getSelectedItemPosition()) {
                historySourceFilter.setSelection(historySourceFilterPosition);
            }
            if (historyStatusFilterPosition != historyStatusFilter.getSelectedItemPosition()) {
                historyStatusFilter.setSelection(historyStatusFilterPosition);
            }
            loadHistoryPage();
            historyScroll.post(() -> historyScroll.scrollTo(0, historyScrollY));
        } else if (targetPage == workspaceScroll) {
            loadWorkspacePage();
            workspaceScroll.post(() -> workspaceScroll.scrollTo(0, workspaceScrollY));
        } else if (targetPage == settingsScroll) {
            loadSettingsPage();
            settingsScroll.post(() -> settingsScroll.scrollTo(0, settingsScrollY));
        }
    }

    private void switchPage(View targetPage, Button targetNavButton) {
        stopAllPlayback();
        // 保存当前页面状态
        saveCurrentPageState();

        // 隐藏当前页面
        if (currentPage != null) {
            currentPage.setVisibility(View.GONE);
        }

        // 显示目标页面
        targetPage.setVisibility(View.VISIBLE);
        currentPage = targetPage;

        // 恢复目标页面状态
        restorePageState(targetPage);

        // 更新导航按钮状态
        int primary=themePrimaryColor();int soft=themeSoftColor(primary);
        if (currentNavButton != null) styleNavButton(currentNavButton,false,primary,soft);
        styleNavButton(targetNavButton,true,primary,soft);
        currentNavButton = targetNavButton;
    }
    
    private void loadLibraryPage() {
        presetVoicesContainer.removeAllViews();
        String query = librarySearch.getText().toString().trim().toLowerCase(Locale.ROOT);
        int filter = libraryFilter.getSelectedItemPosition();
        List<VoiceCatalog.VoiceOption> voices=VoiceCatalog.all(mobileStore,getPreferencesStore());int shown=0;
        for(VoiceCatalog.VoiceOption voice:voices){if(matchesVoice(filter,query,voice)){addVoiceCard(voice);shown++;}}
        if(shown==0){TextView empty=new TextView(this);empty.setText("没有找到匹配的音色\n调整分类或搜索词，也可以去创作台设计新声音。");empty.setGravity(android.view.Gravity.CENTER);empty.setTextColor(getColor(R.color.muted));empty.setPadding(12,48,12,48);presetVoicesContainer.addView(empty);}
        applyAppearance();
    }

    private boolean matchesVoice(int filter,String query,VoiceCatalog.VoiceOption voice) {
        boolean kind=filter==0||(filter==1&&"official".equals(voice.origin))||(filter==2&&"builtin".equals(voice.origin))||(filter==3&&"design".equals(voice.kind)&&"user".equals(voice.origin))||(filter==4&&"clone".equals(voice.kind))||(filter==5&&voice.favorite);
        return kind&&(query.isEmpty()||(voice.name+voice.description+voice.tags).toLowerCase(Locale.ROOT).contains(query));
    }

    private boolean isVoiceFavorite(String id) {
        if (getPreferencesStore().getBoolean("favorite_" + id, false)) return true;
        for (MobileStore.Voice v : mobileStore.listVoices()) if (v.id.equals(id)) return v.favorite;
        return false;
    }

    private void addVoiceCard(VoiceCatalog.VoiceOption voice) {
        View card = getLayoutInflater().inflate(R.layout.voice_card, presetVoicesContainer, false);
        String initial=voice.name.trim().isEmpty()?"声":voice.name.trim().substring(0,1);
        TextView initialView = card.findViewById(R.id.voice_initial);
        TextView kindView = card.findViewById(R.id.voice_kind);
        initialView.setText(initial);
        ((TextView) card.findViewById(R.id.voice_name)).setText(voice.name);
        kindView.setText(voice.typeLabel());
        // 4 色音色分类区分（官方预置紫 / 内置设计绿 / 授权克隆蓝 / 我的设计琥珀）
        int toneFg, toneBg;
        if ("clone".equals(voice.kind)) {
            toneFg = getColor(R.color.sky);
            toneBg = getColor(R.color.sky_soft);
        } else if ("builtin".equals(voice.origin)) {
            toneFg = getColor(R.color.mint_dark);
            toneBg = getColor(R.color.success_soft);
        } else if ("official".equals(voice.origin)) {
            toneFg = themePrimaryColor();
            toneBg = getColor(R.color.iris_soft);
        } else {
            toneFg = getColor(R.color.ochre);
            toneBg = getColor(R.color.ochre_soft);
        }
        int toneStroke = android.graphics.Color.argb(95, android.graphics.Color.red(toneFg), android.graphics.Color.green(toneFg), android.graphics.Color.blue(toneFg));
        initialView.setBackground(roundedSurface(toneBg, toneStroke, 13));
        initialView.setTextColor(toneFg);
        kindView.setBackground(roundedSurface(toneBg, toneStroke, 8));
        kindView.setTextColor(toneFg);

        ((TextView) card.findViewById(R.id.voice_desc)).setText(voice.description);
        List<String> tagList = VoiceCatalog.tags(voice);
        if (tagList.size() > 6) tagList = tagList.subList(0, 6);
        String meta = (tagList.isEmpty() ? "" : String.join(" · ", tagList) + "\n") + ("en".equals(voice.language) ? "English" : "中文") + (voice.authorized ? " · 授权已确认" : "");
        ((TextView) card.findViewById(R.id.voice_meta)).setText(meta);
        Button favorite = card.findViewById(R.id.favorite_voice_button);
        favorite.setText(voice.favorite ? R.string.voice_favorited : R.string.voice_favorite);
        favorite.setOnClickListener(view -> {
            boolean next = !voice.favorite;
            getPreferencesStore().edit().putBoolean("favorite_" + voice.id, next).apply();
            if (!voice.protectedVoice) mobileStore.setFavorite(voice.id, next);
            loadLibraryPage();
        });
        Button preview=card.findViewById(R.id.preview_voice_card_button);preview.setText(voice.previewUri.isEmpty()?R.string.generate_and_play_preview:R.string.play_preview);preview.setOnClickListener(view->previewVoice(voice,voice.previewText));
        Button sample=card.findViewById(R.id.play_sample_button);sample.setVisibility("clone".equals(voice.kind)&&!voice.sampleUri.isEmpty()?View.VISIBLE:View.GONE);sample.setOnClickListener(view->startPlayback(Uri.parse(voice.sampleUri)));
        card.findViewById(R.id.use_voice_button).setOnClickListener(view -> chooseVoice(voice.id));
        Button edit=card.findViewById(R.id.edit_voice_button);edit.setVisibility(!voice.protectedVoice?View.VISIBLE:View.GONE);edit.setOnClickListener(view->editVoiceMetadata(voice));
        Button delete = card.findViewById(R.id.delete_voice_button);
        delete.setVisibility(!voice.protectedVoice ? View.VISIBLE : View.GONE);
        delete.setOnClickListener(view -> new AlertDialog.Builder(this).setTitle("删除音色“" + voice.name + "”及其本地样本？")
            .setMessage("已经生成的成品音频不受影响。")
            .setNegativeButton("取消", null).setPositiveButton("删除", (d, which) -> { deletePrivateUri(voice.sampleUri);deletePrivateUri(voice.previewUri);mobileStore.removeVoice(voice.id);loadLibraryPage();refreshStudioVoices(null); }).show());
        presetVoicesContainer.addView(card);
    }

    private void editVoiceMetadata(VoiceCatalog.VoiceOption voice){
        LinearLayout fields=new LinearLayout(this);fields.setOrientation(LinearLayout.VERTICAL);int pad=(int)(20*getResources().getDisplayMetrics().density);fields.setPadding(pad,0,pad,0);
        EditText name=new EditText(this);name.setHint("音色名称");name.setSingleLine(true);name.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(80)});name.setText(voice.name);fields.addView(name,new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT,LinearLayout.LayoutParams.WRAP_CONTENT));
        EditText note=new EditText(this);note.setHint("design".equals(voice.kind)?"音色描述":"使用备注");note.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter("design".equals(voice.kind)?4000:800)});note.setMinLines(3);note.setGravity(android.view.Gravity.TOP);note.setText(voice.description);fields.addView(note,new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT,LinearLayout.LayoutParams.WRAP_CONTENT));
        EditText tagsEdit=new EditText(this);tagsEdit.setHint("音色标签（逗号分隔，如：温柔, 叙事，最多 8 个）");tagsEdit.setSingleLine(true);tagsEdit.setText(voice.tags==null?"":voice.tags.replace(",",", "));fields.addView(tagsEdit,new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT,LinearLayout.LayoutParams.WRAP_CONTENT));
        AlertDialog dialog=new AlertDialog.Builder(this).setTitle("修改名称、备注与标签").setView(fields).setNegativeButton("取消",null).setPositiveButton("保存",null).create();
        dialog.setOnShowListener(ignored->dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view->{String nextName=name.getText().toString().trim();if(nextName.isEmpty()){name.setError("请输入音色名称");return;}String nextNote=note.getText().toString().trim();if("design".equals(voice.kind)&&nextNote.isEmpty()){note.setError("设计音色描述不能为空");return;}String nextTags=normalizeTagCsv(tagsEdit.getText().toString());if("design".equals(voice.kind)&&!nextNote.equals(voice.description)&&!voice.previewUri.isEmpty())deletePrivateUri(voice.previewUri);mobileStore.updateVoiceMetadata(voice.id,nextName,nextNote,nextTags);dialog.dismiss();loadLibraryPage();refreshStudioVoices(voice.id);Toast.makeText(this,"音色信息与标签已更新",Toast.LENGTH_SHORT).show();}));dialog.show();
    }

    private void deletePrivateUri(String value){if(value==null||value.isEmpty())return;try{Uri uri=Uri.parse(value);if("file".equals(uri.getScheme())){File file=new File(uri.getPath());String root=getFilesDir().getCanonicalPath()+File.separator;if(file.getCanonicalPath().startsWith(root))file.delete();}}catch(Exception ignored){}}
    
    private void refreshHistoryProjectFilter() {
        int prevPos = historyProjectFilter.getSelectedItemPosition();
        String selectedProjectId = (prevPos > 0 && prevPos <= historyProjectsList.size()) ? historyProjectsList.get(prevPos - 1).id : "";
        historyProjectsList = mobileStore.listProjects();
        List<String> labels = new ArrayList<>();
        labels.add(getString(R.string.history_all_projects));
        int nextPos = 0;
        for (int i = 0; i < historyProjectsList.size(); i++) {
            MobileStore.Project p = historyProjectsList.get(i);
            labels.add(p.title.isEmpty() ? "未命名作品" : p.title);
            if (!selectedProjectId.isEmpty() && selectedProjectId.equals(p.id)) nextPos = i + 1;
        }
        historyProjectFilter.setAdapter(new ArrayAdapter<>(this, android.R.layout.simple_spinner_dropdown_item, labels));
        historyProjectFilter.setSelection(nextPos);
    }

    private boolean historyProjectsChanged(List<MobileStore.Project> latest) {
        if (historyProjectsList.size() != latest.size()) return true;
        for (int i = 0; i < latest.size(); i++) {
            MobileStore.Project a = historyProjectsList.get(i);
            MobileStore.Project b = latest.get(i);
            if (!a.id.equals(b.id) || !a.title.equals(b.title)) return true;
        }
        return false;
    }

    private void loadHistoryPage() {
        if (historyProjectFilter.getAdapter() == null || historyProjectsChanged(mobileStore.listProjects())) {
            refreshHistoryProjectFilter();
        }
        purgeExpiredTrash();
        reconcileMediaStore();
        historyContainer.removeAllViews();
        boolean trash = historyViewGroup.getCheckedRadioButtonId() == R.id.history_trash;
        historyPageTitle.setText(trash?"查看已删除的生成记录":"查看每次生成的完整记录");historyPageDescription.setText(trash?"删除后保留七天，期间可恢复或永久删除。":"支持按项目、模式、来源和日期筛选，支持行内播放与批量下载 ZIP。");
        historyClearDateButton.setVisibility(historyDateFrom>0?View.VISIBLE:View.GONE);
        List<MobileStore.Generation> items = filteredHistory();
        selectedHistoryIds.retainAll(idsOf(items));
        updatingHistorySelection=true;historySelectAll.setChecked(!items.isEmpty()&&selectedHistoryIds.size()==items.size());updatingHistorySelection=false;
        historySelectedCount.setText("已选 "+selectedHistoryIds.size()+" 条");historyBulkExport.setVisibility(trash?View.GONE:View.VISIBLE);historyBulkTrash.setVisibility(trash?View.GONE:View.VISIBLE);historyBulkRestore.setVisibility(trash?View.VISIBLE:View.GONE);historyBulkPurge.setVisibility(trash?View.VISIBLE:View.GONE);
        if (items.isEmpty()) {
            historyEmptyText.setVisibility(View.VISIBLE);
            historyEmptyText.setText(trash ? "回收站是空的\n删除的生成记录会在这里保留七天。" : getString(R.string.history_empty));
            applyAppearance();return;
        }
        historyEmptyText.setVisibility(View.GONE);
        for (MobileStore.Generation item : items) {
            View card = getLayoutInflater().inflate(R.layout.history_card, historyContainer, false);
            ((TextView) card.findViewById(R.id.file_name)).setText(item.voiceName + " · " + modeLabel(item.mode));
            TextView status=card.findViewById(R.id.history_status);status.setText("completed".equals(item.status)?"完成":"failed".equals(item.status)?"失败":"处理中");status.setTextColor(getColor("failed".equals(item.status)?R.color.error:"running".equals(item.status)?R.color.ochre:R.color.mint_dark));status.setBackgroundTintList(android.content.res.ColorStateList.valueOf(getColor("failed".equals(item.status)?R.color.danger_soft:"running".equals(item.status)?R.color.ochre_soft:R.color.success_soft)));
            ((TextView) card.findViewById(R.id.history_summary)).setText(item.text);
            ((TextView) card.findViewById(R.id.file_time)).setText(new SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.getDefault()).format(new Date(item.createdAt)));
            ((TextView) card.findViewById(R.id.file_size)).setText(formatFileSize(item.size));
            Uri audioUri = item.uri.isEmpty()?null:Uri.parse(item.uri);
            Button playHistory=card.findViewById(R.id.play_history_button);Button downloadHistory=card.findViewById(R.id.share_history_button);playHistory.setEnabled(audioUri!=null);downloadHistory.setEnabled(audioUri!=null);
            playHistory.setOnClickListener(view -> { if(audioUri!=null){currentAudioUri = audioUri; startPlayback(audioUri);} });downloadHistory.setText(R.string.download);
            downloadHistory.setOnClickListener(view -> {if(audioUri!=null)requestDownload(audioUri,item.format,item.fileName);});
            CheckBox select=card.findViewById(R.id.history_select);select.setChecked(selectedHistoryIds.contains(item.id));select.setOnCheckedChangeListener((button,checked)->{if(checked)selectedHistoryIds.add(item.id);else selectedHistoryIds.remove(item.id);updateHistorySelectionUi(items);});
            card.findViewById(R.id.detail_history_button).setOnClickListener(view -> showGenerationDetail(item));
            Button delete = card.findViewById(R.id.delete_history_button);
            delete.setText(trash ? R.string.delete_forever : R.string.move_to_trash);
            delete.setOnClickListener(view -> {
                if (!trash) { mobileStore.trash(item.id); loadHistoryPage(); }
                else new AlertDialog.Builder(this).setTitle("永久删除这条记录？").setMessage("音频文件也会从手机中删除，此操作不可恢复。")
                    .setNegativeButton("取消", null).setPositiveButton("永久删除", (d, which) -> { deleteGenerationMedia(item); mobileStore.removeGeneration(item.id); loadHistoryPage(); }).show();
            });
            Button restore=card.findViewById(R.id.restore_history_button);restore.setVisibility(trash?View.VISIBLE:View.GONE);restore.setOnClickListener(view->{mobileStore.restore(item.id);selectedHistoryIds.remove(item.id);loadHistoryPage();Toast.makeText(this,"记录已恢复",Toast.LENGTH_SHORT).show();});
            historyContainer.addView(card);
        }
        applyAppearance();
    }

    private List<MobileStore.Generation> filteredHistory(){
        MobileStore.GenerationFilter f=new MobileStore.GenerationFilter();
        f.trash=historyViewGroup.getCheckedRadioButtonId()==R.id.history_trash;
        int projPos=historyProjectFilter!=null?historyProjectFilter.getSelectedItemPosition():0;
        if(projPos>0&&projPos-1<historyProjectsList.size())f.projectId=historyProjectsList.get(projPos-1).id;
        f.query=historySearch.getText().toString();f.mode=historyModeFilter.getSelectedItemPosition()==1?"preset":historyModeFilter.getSelectedItemPosition()==2?"design":historyModeFilter.getSelectedItemPosition()==3?"clone":"";f.source=historySourceFilter.getSelectedItemPosition()==1?"official":historySourceFilter.getSelectedItemPosition()==2?"builtin":historySourceFilter.getSelectedItemPosition()==3?"user":"";f.status=historyStatusFilter.getSelectedItemPosition()==1?"completed":historyStatusFilter.getSelectedItemPosition()==2?"failed":historyStatusFilter.getSelectedItemPosition()==3?"running":"";f.from=historyDateFrom;f.to=historyDateTo;return mobileStore.listGenerations(f);
    }

    private void exportSelectedHistoryZip() {
        if (selectedHistoryIds.isEmpty()) { Toast.makeText(this, "请先勾选要下载的记录", Toast.LENGTH_SHORT).show(); return; }
        pendingBulkExportItems = new ArrayList<>();
        for (MobileStore.Generation item : filteredHistory()) {
            if (selectedHistoryIds.contains(item.id) && "completed".equals(item.status) && !item.uri.isEmpty()) pendingBulkExportItems.add(item);
        }
        if (pendingBulkExportItems.isEmpty()) { Toast.makeText(this, "所选记录中没有可导出的已完成音频", Toast.LENGTH_SHORT).show(); return; }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("application/zip");
        intent.putExtra(Intent.EXTRA_TITLE, "shengyu-audio-export-" + new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date()) + ".zip");
        startActivityForResult(intent, EXPORT_SELECTED_ZIP_REQUEST);
    }
    private Set<String> idsOf(List<MobileStore.Generation> items){Set<String> ids=new LinkedHashSet<>();for(MobileStore.Generation item:items)ids.add(item.id);return ids;}
    private void updateHistorySelectionUi(List<MobileStore.Generation> items){historySelectedCount.setText("已选 "+selectedHistoryIds.size()+" 条");updatingHistorySelection=true;historySelectAll.setChecked(!items.isEmpty()&&selectedHistoryIds.size()==items.size());updatingHistorySelection=false;}
    private String modeLabel(String mode){return "preset".equals(mode)||"预置合成".equals(mode)?"官方预置":"design".equals(mode)||"音色设计".equals(mode)?"设计音色":"克隆音色";}

    private void chooseHistoryDate(){
        java.util.Calendar now=java.util.Calendar.getInstance();new android.app.DatePickerDialog(this,(view,year,month,day)->{java.util.Calendar start=java.util.Calendar.getInstance();start.set(year,month,day,0,0,0);start.set(java.util.Calendar.MILLISECOND,0);historyDateFrom=start.getTimeInMillis();historyDateTo=historyDateFrom+86400000L-1;historyDateButton.setText(new SimpleDateFormat("yyyy年M月d日",Locale.getDefault()).format(new Date(historyDateFrom)));selectedHistoryIds.clear();loadHistoryPage();},now.get(java.util.Calendar.YEAR),now.get(java.util.Calendar.MONTH),now.get(java.util.Calendar.DAY_OF_MONTH)).show();
        historyDateButton.setOnLongClickListener(v->{historyDateFrom=0;historyDateTo=0;historyDateButton.setText(R.string.history_all_dates);loadHistoryPage();return true;});
    }

    private void bulkHistoryAction(String action){
        if(selectedHistoryIds.isEmpty())return;Runnable perform=()->{for(String id:new ArrayList<>(selectedHistoryIds)){if("trash".equals(action))mobileStore.trash(id);else if("restore".equals(action))mobileStore.restore(id);else{for(MobileStore.Generation item:mobileStore.listGenerations(true,""))if(item.id.equals(id))deleteGenerationMedia(item);mobileStore.removeGeneration(id);}}int count=selectedHistoryIds.size();selectedHistoryIds.clear();loadHistoryPage();Toast.makeText(this,"purge".equals(action)?"已永久删除 "+count+" 条记录":"restore".equals(action)?"记录已恢复":"已移入回收站，7 天后永久删除",Toast.LENGTH_SHORT).show();};
        if("purge".equals(action))new AlertDialog.Builder(this).setTitle("永久删除 "+selectedHistoryIds.size()+" 条记录及音频？").setMessage("此操作不可撤销。").setNegativeButton("取消",null).setPositiveButton("永久删除",(d,w)->perform.run()).show();else perform.run();
    }

    private void deleteGenerationMedia(MobileStore.Generation item){if(item.uri.isEmpty())return;try{Uri uri=Uri.parse(item.uri);if("content".equals(uri.getScheme()))getContentResolver().delete(uri,null,null);else deletePrivateUri(item.uri);}catch(Exception ignored){}}

    private String sourceLabel(String source){return "official".equals(source)?"官方预置":"builtin".equals(source)?"内置设计":"user".equals(source)?"我的音色":source;}

    private void showGenerationDetail(MobileStore.Generation item) {
        String detail = "精确时间：" + new SimpleDateFormat("yyyy年MM月dd日 HH:mm:ss", Locale.getDefault()).format(new Date(item.createdAt))
            + "\n音色来源：" + sourceLabel(item.source) + " · " + item.voiceName + "（" + modeLabel(item.mode) + "）\n音频 / 生成时长：" + (item.durationMs>0?String.format(Locale.getDefault(),"%.2f 秒",item.durationMs/1000f):"暂无")+" / "+(item.elapsedMs>0?String.format(Locale.getDefault(),"%.2f 秒",item.elapsedMs/1000f):"暂无")
            + "\n模型与格式：" + item.model + " · " + item.format.toUpperCase(Locale.ROOT)+(item.error.isEmpty()?"":"\n错误："+item.error)
            + "\n\n导演指令 / 音色描述：\n" + (item.direction.isEmpty() ? "无" : item.direction) + "\n\n完整文本稿：\n" + (item.text.isEmpty()?"由模型生成试听文本":item.text)+"\n\nToken usage：\n"+(item.usage.isEmpty()?"未返回":item.usage);
        AlertDialog.Builder dialog=new AlertDialog.Builder(this).setTitle(R.string.history_detail_title).setMessage(detail).setNegativeButton("关闭",null);
        if(!item.text.isEmpty()){
            dialog.setNeutralButton(R.string.copy_script,(d,which)->{
                android.content.ClipboardManager clipboard=(android.content.ClipboardManager)getSystemService(CLIPBOARD_SERVICE);
                if(clipboard!=null){clipboard.setPrimaryClip(android.content.ClipData.newPlainText("ShengYu",item.text));Toast.makeText(this,"文本已复制到剪贴板",Toast.LENGTH_SHORT).show();}
            });
        }
        if(item.deletedAt>0)dialog.setPositiveButton(R.string.restore,(d,which)->{mobileStore.restore(item.id);loadHistoryPage();});
        else if(!item.voiceId.isEmpty())dialog.setPositiveButton(R.string.use_voice_again,(d,which)->chooseVoice(item.voiceId));
        else if(!item.uri.isEmpty())dialog.setPositiveButton(R.string.download,(d,which)->requestDownload(Uri.parse(item.uri),item.format,item.fileName));
        dialog.show();
    }
    
    private void loadWorkspacePage() {
        purgeExpiredTrash();
        reconcileMediaStore();
        long[] stats = mobileStore.stats();
        long voiceBytes=directorySize(new File(getFilesDir(),"voices"));long previewBytes=directorySize(new File(getFilesDir(),"previews"));
        workspaceStatsText.setText("数据库\n"+formatFileSize(mobileStore.databaseBytes())+" · "+stats[3]+" 个项目\n\n生成音频\n"+formatFileSize(stats[1])+" · "+stats[0]+" 条记录\n\n音色样本\n"+formatFileSize(voiceBytes)+" · "+VoiceCatalog.all(mobileStore,getPreferencesStore()).size()+" 个音色\n\n试听缓存\n"+formatFileSize(previewBytes)+" · 可安全清理");
        long last=getPreferencesStore().getLong("last_backup_at",0);workspaceLastBackup.setText(last>0?"最近备份："+new SimpleDateFormat("yyyy-MM-dd HH:mm",Locale.getDefault()).format(new Date(last)):getString(R.string.workspace_never_backup));
    }
    
    private void loadSettingsPage() {
        // 加载当前设置
        updatingSettingsControls=true;
        String appearance = getPreferencesStore().getString("appearance", "auto");pendingAppearance=appearance;
        if ("light".equals(appearance)) appearanceGroup.check(R.id.appearance_light);
        else if ("dark".equals(appearance)) appearanceGroup.check(R.id.appearance_dark);
        else appearanceGroup.check(R.id.appearance_auto);

        String fontSize = getPreferencesStore().getString("font_size", "standard");pendingFontSize=fontSize;
        if ("small".equals(fontSize)) fontSizeGroup.check(R.id.font_small);
        else if ("large".equals(fontSize)) fontSizeGroup.check(R.id.font_large);
        else if ("extra-large".equals(fontSize)) fontSizeGroup.check(R.id.font_extra_large);
        else fontSizeGroup.check(R.id.font_standard);
        
        String theme = getPreferencesStore().getString("theme", "iris");pendingTheme=theme;
        if ("ocean".equals(theme)) themeGroup.check(R.id.theme_ocean);
        else if ("forest".equals(theme)) themeGroup.check(R.id.theme_forest);
        else if ("amber".equals(theme)) themeGroup.check(R.id.theme_amber);
        else themeGroup.check(R.id.theme_iris);
        updatingSettingsControls=false;
        
        // 显示 API 状态
        try {
            String apiKey = securePreferences.getApiKey();
            if (apiKey.isEmpty()) {
                settingsApiStatus.setText("尚未配置 API Key");
                settingsApiStatus.setTextColor(getColor(R.color.error));
            } else {
                settingsApiStatus.setText("API Key 已配置");
                settingsApiStatus.setTextColor(getColor(R.color.mint_dark));
            }
        } catch (Exception e) {
            settingsApiStatus.setText("无法读取 API Key");
            settingsApiStatus.setTextColor(getColor(R.color.error));
        }
        
        String apiBase = getPreferencesStore().getString("api_base", DEFAULT_BASE);
        settingsApiBase.setText(apiBase);
        settingsApiKeyInput.setText("");
        settingsClearApi.setChecked(false);settingsClearApi.setVisibility(hasSavedApiKey()?View.VISIBLE:View.GONE);
        applyAppearance();
    }
    
    private void openWorkspaceFolder() {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        Uri initial=android.provider.DocumentsContract.buildDocumentUri("com.android.externalstorage.documents","primary:Music/ShengYu");intent.putExtra(android.provider.DocumentsContract.EXTRA_INITIAL_URI,initial);
        try {
            startActivity(Intent.createChooser(intent, "查看 Music/ShengYu 中的声音"));
        } catch (Exception e) {
            Toast.makeText(this, "请使用系统文件管理器访问 Music/ShengYu。", Toast.LENGTH_LONG).show();
        }
    }
    
    private String formatFileSize(long size) {
        if (size < 1024) return size + " B";
        if (size < 1024 * 1024) return String.format(Locale.getDefault(), "%.1f KB", size / 1024.0);
        return String.format(Locale.getDefault(), "%.2f MB", size / 1024.0 / 1024.0);
    }
    private long directorySize(File directory){long total=0;if(directory==null||!directory.exists())return 0;File[] files=directory.listFiles();if(files!=null)for(File file:files)total+=file.isDirectory()?directorySize(file):file.length();return total;}

    private void reconcileMediaStore() {
        String[] projection = {MediaStore.Audio.Media._ID, MediaStore.Audio.Media.DISPLAY_NAME, MediaStore.Audio.Media.SIZE,
            MediaStore.Audio.Media.DATE_ADDED, MediaStore.Audio.Media.MIME_TYPE};
        String selection = MediaStore.Audio.Media.RELATIVE_PATH + "=?";
        try (Cursor c = getContentResolver().query(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, projection, selection,
            new String[]{Environment.DIRECTORY_MUSIC + "/ShengYu/"}, MediaStore.Audio.Media.DATE_ADDED + " DESC")) {
            if (c == null) return;
            while (c.moveToNext()) {
                long mediaId = c.getLong(0); Uri uri = Uri.withAppendedPath(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, String.valueOf(mediaId));
                if (mobileStore.hasUri(uri.toString())) continue;
                String display = c.getString(1);
                MobileStore.Generation g = new MobileStore.Generation(); g.id="media:"+mediaId; g.uri=uri.toString(); g.fileName=(display != null && !display.isEmpty()) ? display : ("ShengYu-" + mediaId);
                g.text="由旧版声屿生成的音频"; g.direction=""; g.voiceName="历史音频"; g.mode="preset"; g.source="official"; g.status="completed"; g.model="TTS";
                String mime=c.getString(4); g.format=mime != null && mime.contains("mpeg") ? "mp3" : "wav"; g.size=c.getLong(2); g.elapsedMs=0;
                g.createdAt=c.getLong(3)*1000L; mobileStore.addGeneration(g);
            }
        } catch (Exception ignored) { }
    }

    private void requestDownload(Uri uri,String format,String suggestedName) {
        pendingDownloadUri=uri;pendingDownloadFormat="mp3".equalsIgnoreCase(format)?"mp3":"wav";
        String name=suggestedName==null||suggestedName.trim().isEmpty()?"ShengYu-"+new SimpleDateFormat("yyyyMMdd-HHmmss",Locale.US).format(new Date())+"."+pendingDownloadFormat:suggestedName;
        if(!name.toLowerCase(Locale.ROOT).endsWith("."+pendingDownloadFormat))name+="."+pendingDownloadFormat;
        Intent intent=new Intent(Intent.ACTION_CREATE_DOCUMENT);intent.addCategory(Intent.CATEGORY_OPENABLE);intent.setType("mp3".equals(pendingDownloadFormat)?"audio/mpeg":"audio/wav");intent.putExtra(Intent.EXTRA_TITLE,name);startActivityForResult(intent,EXPORT_AUDIO_REQUEST);
    }

    private void exportWorkspace() {
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE); intent.setType("application/zip");
        intent.putExtra(Intent.EXTRA_TITLE, "ShengYu-backup-" + new SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(new Date()) + ".zip");
        startActivityForResult(intent, EXPORT_BACKUP_REQUEST);
    }

    private void importWorkspace() {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE); intent.setType("application/zip");
        startActivityForResult(intent, IMPORT_BACKUP_REQUEST);
    }

    private void emptyTrash() {
        java.util.List<MobileStore.Generation> trash = mobileStore.listGenerations(true, "");
        if (trash.isEmpty()) { Toast.makeText(this, "回收站已经是空的", Toast.LENGTH_SHORT).show(); return; }
        new AlertDialog.Builder(this).setTitle("清空回收站？").setMessage("将永久删除 " + trash.size() + " 条记录及对应音频，无法恢复。")
            .setNegativeButton("取消", null).setPositiveButton("永久删除", (d, which) -> {
                for (MobileStore.Generation item : trash) {
                    deleteGenerationMedia(item);
                    mobileStore.removeGeneration(item.id);
                }
                loadWorkspacePage(); Toast.makeText(this, "回收站已清空", Toast.LENGTH_SHORT).show();
            }).show();
    }

    private void cleanupWorkspace(String action){
        if("trash".equals(action)){emptyTrash();return;}List<MobileStore.Generation> targets="expired".equals(action)?mobileStore.expiredTrash():"failed".equals(action)?mobileStore.failedGenerations():new ArrayList<>();
        if("previews".equals(action)){new AlertDialog.Builder(this).setTitle("删除全部固定试听缓存？").setMessage("下次试听需重新生成。").setNegativeButton("取消",null).setPositiveButton("清理",(d,w)->{File dir=new File(getFilesDir(),"previews");File[] files=dir.listFiles();int count=0;if(files!=null)for(File file:files)if(file.delete())count++;for(MobileStore.Voice voice:mobileStore.listVoices())mobileStore.setPreviewUri(voice.id,"");SharedPreferences.Editor editor=getPreferencesStore().edit();for(VoiceCatalog.VoiceOption voice:VoiceCatalog.system(getPreferencesStore()))editor.remove("preview_"+voice.id);editor.apply();refreshStudioVoices(null);loadWorkspacePage();Toast.makeText(this,"清理完成，处理 "+count+" 项",Toast.LENGTH_SHORT).show();}).show();return;}
        for(MobileStore.Generation item:targets){deleteGenerationMedia(item);mobileStore.removeGeneration(item.id);}loadWorkspacePage();Toast.makeText(this,"清理完成，处理 "+targets.size()+" 项",Toast.LENGTH_SHORT).show();
    }

    private void purgeExpiredTrash(){for(MobileStore.Generation item:mobileStore.expiredTrash()){deleteGenerationMedia(item);mobileStore.removeGeneration(item.id);}}

    private boolean saveApiFromSettings(boolean showToast) {
        try {
            String entered = settingsApiKeyInput.getText().toString().trim();
            if(settingsClearApi.isChecked())securePreferences.clearApiKey();
            else if (!entered.isEmpty()) {
                if (!entered.matches("^[\\x21-\\x7e]{1,1024}$")) throw new IllegalArgumentException("API Key 包含非法字符。");
                securePreferences.setApiKey(entered);
                settingsApiKeyInput.setText("");
            }
            String base = normalizeBaseUrl(settingsApiBase.getText().toString().trim());
            baseUrlInput.setText(base);
            getPreferencesStore().edit().putString("api_base", base).putBoolean("onboarding_complete",!securePreferences.getApiKey().isEmpty()).apply();
            if (showToast) Toast.makeText(this, "API 配置已保存", Toast.LENGTH_SHORT).show();
            settingsApiStatus.setText(securePreferences.getApiKey().isEmpty()?"尚未配置 API Key":"API Key 已配置");settingsApiStatus.setTextColor(getColor(securePreferences.getApiKey().isEmpty()?R.color.error:R.color.mint_dark));return true;
        } catch (Exception error) {
            settingsApiStatus.setText(error.getMessage()); settingsApiStatus.setTextColor(getColor(R.color.error)); return false;
        }
    }

    private void applyAppearance() {
        String font = pendingFontSize;
        float scale = "small".equals(font) ? 0.875f : "large".equals(font) ? 1.125f : "extra-large".equals(font) ? 1.25f : 1f;
        scaleText(studioScreen, scale);
        int primary=themePrimaryColor();int soft=themeSoftColor(primary);
        boolean dark=isDarkMode();
        int bgStart=dark?android.graphics.Color.parseColor("#0F1117"):android.graphics.Color.WHITE;
        int bgEnd=dark
                ?android.graphics.Color.rgb(
                        (int)(15*0.86f+android.graphics.Color.red(primary)*0.14f),
                        (int)(17*0.86f+android.graphics.Color.green(primary)*0.14f),
                        (int)(23*0.86f+android.graphics.Color.blue(primary)*0.14f))
                :mixWithWhite(primary,0.91f);
        studioScreen.setBackground(new android.graphics.drawable.GradientDrawable(
                android.graphics.drawable.GradientDrawable.Orientation.TL_BR,
                new int[]{bgStart,bgEnd}));
        applyThemeColors(studioScreen,primary,soft);
        int[] primaryButtons = {R.id.generate_button, R.id.share_button, R.id.settings_save_button};
        for (int id : primaryButtons) { View v=findViewById(id); if (v instanceof Button) ((Button)v).setBackgroundTintList(android.content.res.ColorStateList.valueOf(primary)); }
        int[] navIds={R.id.nav_create,R.id.nav_library,R.id.nav_history,R.id.nav_workspace,R.id.open_settings_button};for(int id:navIds){Button nav=findViewById(id);styleNavButton(nav,nav==currentNavButton,primary,soft);}
        styleModeTabs(primary,soft);
        progressBar.setIndeterminateTintList(android.content.res.ColorStateList.valueOf(primary));
    }

    private int themePrimaryColor(){
        String theme=pendingTheme;boolean dark=isDarkMode();
        // 深色模式下强调色使用浅色变体，保证在深底上可读。
        if(dark)return android.graphics.Color.parseColor("ocean".equals(theme)?"#60A5FA":"forest".equals(theme)?"#34D399":"amber".equals(theme)?"#F59E0B":"#8B7CF6");
        return android.graphics.Color.parseColor("ocean".equals(theme)?"#2563EB":"forest".equals(theme)?"#0F766E":"amber".equals(theme)?"#C26D18":"#6C5CE7");
    }
    private int themeSoftColor(int primary){return android.graphics.Color.argb(28,android.graphics.Color.red(primary),android.graphics.Color.green(primary),android.graphics.Color.blue(primary));}
    private void styleNavButton(Button button,boolean active,int primary,int soft){if(button==null)return;android.graphics.drawable.GradientDrawable background=new android.graphics.drawable.GradientDrawable();background.setColor(active?soft:android.graphics.Color.TRANSPARENT);background.setCornerRadius(13*getResources().getDisplayMetrics().density);button.setBackground(background);button.setBackgroundTintList(null);int tint=active?primary:getColor(R.color.muted);button.setTextColor(tint);button.setCompoundDrawableTintList(android.content.res.ColorStateList.valueOf(tint));}
    private int mixWithWhite(int color,float amount){return android.graphics.Color.rgb((int)(android.graphics.Color.red(color)*(1-amount)+255*amount),(int)(android.graphics.Color.green(color)*(1-amount)+255*amount),(int)(android.graphics.Color.blue(color)*(1-amount)+255*amount));}
    private android.graphics.drawable.GradientDrawable roundedSurface(int fill,int stroke,float radius){android.graphics.drawable.GradientDrawable shape=new android.graphics.drawable.GradientDrawable();shape.setColor(fill);shape.setCornerRadius(radius*getResources().getDisplayMetrics().density);if(stroke!=android.graphics.Color.TRANSPARENT)shape.setStroke((int)getResources().getDisplayMetrics().density,stroke);return shape;}
    private android.graphics.drawable.StateListDrawable secondarySurface(int primary,int soft){android.graphics.drawable.StateListDrawable states=new android.graphics.drawable.StateListDrawable();states.addState(new int[]{android.R.attr.state_pressed},roundedSurface(soft,mixWithWhite(primary,.38f),11));states.addState(new int[]{},roundedSurface(getColor(R.color.surface),mixWithWhite(primary,.58f),11));return states;}
    private void styleModeTabs(int primary,int soft){
        int selected=modeGroup.getCheckedRadioButtonId();
        boolean dark=isDarkMode();
        int irisAccent=android.graphics.Color.parseColor(dark?"#8B7CF6":"#6C5CE7");
        int sageAccent=android.graphics.Color.parseColor(dark?"#4ADE80":"#2D7A5B");
        int ochreAccent=android.graphics.Color.parseColor(dark?"#FBBF24":"#B86E22");
        int tab2Accent="forest".equals(pendingTheme)?irisAccent:sageAccent;
        int tab3Accent="amber".equals(pendingTheme)?irisAccent:ochreAccent;
        int[] ids={R.id.mode_preset,R.id.mode_design,R.id.mode_clone};
        int[] accents={primary, tab2Accent, tab3Accent};
        int[] softs={soft, themeSoftColor(tab2Accent), themeSoftColor(tab3Accent)};
        for(int idx=0;idx<ids.length;idx++){
            int id=ids[idx];
            android.widget.RadioButton tab=findViewById(id);
            boolean active=id==selected;
            int acc=accents[idx];
            int bg=softs[idx];
            int stroke=android.graphics.Color.argb(110,android.graphics.Color.red(acc),android.graphics.Color.green(acc),android.graphics.Color.blue(acc));
            tab.setBackground(roundedSurface(active?bg:android.graphics.Color.TRANSPARENT,active?stroke:android.graphics.Color.TRANSPARENT,11));
            tab.setCompoundDrawableTintList(android.content.res.ColorStateList.valueOf(acc));
        }
    }

    private void applyThemeColors(View view,int primary,int soft){
        if(view instanceof TextView){TextView text=(TextView)view;Integer base=baseTextColors.get(text);if(base==null){base=text.getCurrentTextColor();baseTextColors.put(text,base);}if(base==getColor(R.color.iris)||base==getColor(R.color.iris_hover)){text.setTextColor(primary);if(text instanceof Button)((Button)text).setCompoundDrawableTintList(android.content.res.ColorStateList.valueOf(primary));}}
        if(view instanceof Button){Button button=(Button)view;if("secondary".equals(String.valueOf(button.getTag()))){button.setBackground(secondarySurface(primary,soft));button.setBackgroundTintList(null);}else{android.content.res.ColorStateList tint=button.getBackgroundTintList();Integer base=baseBackgroundTints.get(button);if(base==null&&tint!=null){base=tint.getDefaultColor();baseBackgroundTints.put(button,base);}if(base!=null){if(base==getColor(R.color.iris))button.setBackgroundTintList(android.content.res.ColorStateList.valueOf(primary));else if(base==getColor(R.color.iris_soft))button.setBackgroundTintList(android.content.res.ColorStateList.valueOf(soft));}}}
        if(view instanceof android.widget.CompoundButton)((android.widget.CompoundButton)view).setButtonTintList(android.content.res.ColorStateList.valueOf(primary));
        if(view instanceof ViewGroup){ViewGroup group=(ViewGroup)view;for(int i=0;i<group.getChildCount();i++)applyThemeColors(group.getChildAt(i),primary,soft);}
    }

    private void scaleText(View view, float scale) {
        if (view instanceof TextView) {
            TextView text = (TextView) view;
            Float base = baseTextSizes.get(text);
            if (base == null) { base = text.getTextSize() / getResources().getDisplayMetrics().scaledDensity; baseTextSizes.put(text, base); }
            text.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, base * scale);
        }
        if (view instanceof ViewGroup) {
            ViewGroup group=(ViewGroup)view; for (int i=0;i<group.getChildCount();i++) scaleText(group.getChildAt(i), scale);
        }
    }

    private void loadSettings() {
        baseUrlInput.setText(getPreferencesStore().getString("api_base", DEFAULT_BASE));
        try {
            boolean configured = !securePreferences.getApiKey().isEmpty();
            if (configured) apiKeyInput.setHint(R.string.api_key_saved_hint);
            showStudio(configured && getPreferencesStore().getBoolean("onboarding_complete", false));
        } catch (Exception error) {
            showStudio(false);
            setStatus("无法读取安全存储，请重新保存 API Key。", true);
        }
    }

    private void showStudio(boolean show) {
        studioScreen.setVisibility(show ? View.VISIBLE : View.GONE);
        setupScreen.setVisibility(show ? View.GONE : View.VISIBLE);
        setupBackButton.setVisibility(show || hasSavedApiKey() ? View.VISIBLE : View.INVISIBLE);
        clearKeyButton.setVisibility(hasSavedApiKey()?View.VISIBLE:View.GONE);
        if(show)checkMimoHealth();
    }

    private void testMimoConnection() {
        if (!hasSavedApiKey()) {
            settingsConnectionProbe.setVisibility(View.VISIBLE);
            settingsConnectionProbe.setText("尚未配置 API Key，请先填写并保存设置。");
            settingsConnectionProbe.setTextColor(getColor(R.color.error));
            return;
        }
        settingsTestConnectionButton.setEnabled(false);
        settingsConnectionProbe.setVisibility(View.VISIBLE);
        settingsConnectionProbe.setText("正在测试模型服务连接…");
        settingsConnectionProbe.setTextColor(getColor(R.color.muted));
        executor.execute(() -> {
            try {
                String base = normalizeBaseUrl(getPreferencesStore().getString("api_base", DEFAULT_BASE));
                HttpResult result = request(base + "/models", "GET", securePreferences.getApiKey(), null);
                if (result.code < 200 || result.code >= 300) throw new IOException(friendlyError(result.code));
                List<String> available = new ArrayList<>();
                JSONArray data = new JSONObject(result.body).optJSONArray("data");
                if (data != null) {
                    for (int i = 0; i < data.length(); i++) {
                        String id = data.getJSONObject(i).optString("id");
                        if ("mimo-v2.5-tts".equals(id) || "mimo-v2.5-tts-voicedesign".equals(id) || "mimo-v2.5-tts-voiceclone".equals(id)) {
                            available.add(id);
                        }
                    }
                }
                String summary = available.isEmpty() ? "模型服务 API 可用" : "模型服务 API 可用 · 已就绪 " + available.size() + " 个模型";
                runIfAlive(() -> {
                    settingsTestConnectionButton.setEnabled(true);
                    settingsConnectionProbe.setText(summary);
                    settingsConnectionProbe.setTextColor(getColor(R.color.mint_dark));
                    checkMimoHealth();
                });
            } catch (Exception error) {
                runIfAlive(() -> {
                    settingsTestConnectionButton.setEnabled(true);
                    settingsConnectionProbe.setText(errorMessage(error));
                    settingsConnectionProbe.setTextColor(getColor(R.color.error));
                });
            }
        });
    }

    private void openMimoConsole() {
        Intent browser = new Intent(Intent.ACTION_VIEW, Uri.parse("https://mimo.mi.com/platform/console/api-keys"));
        browser.addCategory(Intent.CATEGORY_BROWSABLE);
        try {
            startActivity(browser);
        } catch (android.content.ActivityNotFoundException error) {
            Toast.makeText(this, R.string.open_mimo_console_failed, Toast.LENGTH_LONG).show();
        }
    }

    private void checkAndroidUpdates() {
        TextView statusView = findViewById(R.id.settings_update_status);
        Button btn = findViewById(R.id.settings_check_update_button);
        if (btn != null) btn.setEnabled(false);
        if (statusView != null) statusView.setText("正在检查 GitHub 最新版本…");
        executor.execute(() -> {
            java.net.HttpURLConnection conn = null;
            try {
                java.net.URL url = new java.net.URL("https://api.github.com/repos/YFan945/ShengYu-TTS/releases/latest");
                conn = (java.net.HttpURLConnection) url.openConnection();
                conn.setInstanceFollowRedirects(false);
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(10000);
                conn.setReadTimeout(10000);
                conn.setRequestProperty("Accept", "application/vnd.github+json");
                conn.setRequestProperty("User-Agent", "ShengYu-Android/" + BuildConfig.VERSION_NAME);
                int code = conn.getResponseCode();
                if (code != 200) throw new java.io.IOException("HTTP " + code);
                java.io.ByteArrayOutputStream baos = new java.io.ByteArrayOutputStream();
                try (java.io.InputStream in = conn.getInputStream()) {
                    byte[] buf = new byte[4096];
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        if (baos.size() + n > 2 * 1024 * 1024) throw new java.io.IOException("更新响应超过大小限制");
                        baos.write(buf, 0, n);
                    }
                }
                org.json.JSONObject json = new org.json.JSONObject(baos.toString("UTF-8"));
                String tag = json.optString("tag_name", "").trim();
                String latest = tag.startsWith("v") || tag.startsWith("V") ? tag.substring(1) : tag;
                final String fallbackReleasesUrl = "https://github.com/YFan945/ShengYu-TTS/releases";
                final String allowedRepoPrefix = "https://github.com/YFan945/ShengYu-TTS/";
                String rawHtmlUrl = json.optString("html_url", fallbackReleasesUrl);
                String htmlUrl = rawHtmlUrl.startsWith(allowedRepoPrefix) ? rawHtmlUrl : fallbackReleasesUrl;
                String apkUrl = htmlUrl;
                org.json.JSONArray assets = json.optJSONArray("assets");
                if (assets != null) {
                    for (int i = 0; i < assets.length(); i++) {
                        org.json.JSONObject asset = assets.optJSONObject(i);
                        if (asset != null && asset.optString("name", "").toLowerCase(java.util.Locale.ROOT).endsWith(".apk")) {
                            String dl = asset.optString("browser_download_url", "");
                            if (dl.startsWith(allowedRepoPrefix)) { apkUrl = dl; break; }
                        }
                    }
                }
                boolean hasUpdate = !latest.isEmpty() && compareSemver(latest, BuildConfig.VERSION_NAME) > 0;
                final String downloadTarget = apkUrl;
                final String latestLabel = latest;
                runIfAlive(() -> {
                    if (btn != null) btn.setEnabled(true);
                    if (hasUpdate) {
                        if (statusView != null) statusView.setText("发现新版本 v" + latestLabel + "（当前 v" + BuildConfig.VERSION_NAME + "）");
                        new android.app.AlertDialog.Builder(this)
                                .setTitle("发现新版本 v" + latestLabel)
                                .setMessage("当前版本为 v" + BuildConfig.VERSION_NAME + "，是否前往下载最新 Android 安装包？")
                                .setNegativeButton("稍后", null)
                                .setPositiveButton("前往下载", (d, w) -> {
                                    try {
                                        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(downloadTarget)));
                                    } catch (Exception ignored) { }
                                })
                                .show();
                    } else {
                        if (statusView != null) statusView.setText("已是最新版本（v" + BuildConfig.VERSION_NAME + "）");
                    }
                });
            } catch (Exception ignored) {
                runIfAlive(() -> {
                    if (btn != null) btn.setEnabled(true);
                    if (statusView != null) statusView.setText("暂时无法检查更新（当前 v" + BuildConfig.VERSION_NAME + "）");
                });
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    private static int compareSemver(String a, String b) {
        String[] pa = a.split("\\.");
        String[] pb = b.split("\\.");
        int len = Math.max(pa.length, pb.length);
        for (int i = 0; i < len; i++) {
            int va = 0, vb = 0;
            try { if (i < pa.length) va = Integer.parseInt(pa[i].replaceAll("[^0-9]", "")); } catch (Exception ignored) { }
            try { if (i < pb.length) vb = Integer.parseInt(pb[i].replaceAll("[^0-9]", "")); } catch (Exception ignored) { }
            if (va != vb) return Integer.compare(va, vb);
        }
        return 0;
    }

    private void checkMimoHealth(){
        if(!hasSavedApiKey()){healthStatus.setText("等待 API Key");healthStatus.setTextColor(getColor(R.color.error));return;}healthStatus.setText("正在连接");executor.execute(()->{try{String base=normalizeBaseUrl(getPreferencesStore().getString("api_base",DEFAULT_BASE));HttpResult result=request(base+"/models","GET",securePreferences.getApiKey(),null);runIfAlive(()->{healthStatus.setText(result.code>=200&&result.code<300?"API 已连接":"连接异常");healthStatus.setTextColor(getColor(result.code>=200&&result.code<300?R.color.mint_dark:R.color.error));});}catch(Exception error){runIfAlive(()->{healthStatus.setText("连接异常");healthStatus.setTextColor(getColor(R.color.error));});}});
    }

    private boolean hasSavedApiKey() {
        try { return !securePreferences.getApiKey().isEmpty(); }
        catch (Exception ignored) { return false; }
    }

    private SharedPreferences getPreferencesStore() {
        return getSharedPreferences("shengyu_settings", MODE_PRIVATE);
    }

    private void updateMode(int checkedId) {
        boolean preset = checkedId == R.id.mode_preset;
        boolean design = checkedId == R.id.mode_design;
        designControls.setVisibility(design ? View.VISIBLE : View.GONE);
        cloneControls.setVisibility(!preset && !design ? View.VISIBLE : View.GONE);
        currentResultCard.setVisibility(View.GONE);
        recentVersionsCard.setVisibility(preset ? View.VISIBLE : View.GONE);
        updateScriptModeVisibility();
        creatorEyebrow.setText(preset?"合成音频":design?"设计音色":"克隆音色");creatorTitle.setText(preset?"选择音色并合成音频":design?"描述你需要的声音":"从授权样本创建音色");creatorDescription.setVisibility(preset?View.GONE:View.VISIBLE);creatorDescription.setText(design?R.string.design_lead_hint:R.string.clone_lead_hint);
        scheduleProjectSave();
    }

    private String normalizeBaseUrl() throws Exception {
        return normalizeBaseUrl(baseUrlInput.getText().toString().trim());
    }

    private String normalizeBaseUrl(String raw) throws Exception {
        String value = raw == null ? "" : raw.trim();
        if (value.endsWith("/")) value = value.substring(0, value.length() - 1);
        if (value.endsWith("/chat/completions")) value = value.substring(0, value.length() - "/chat/completions".length());
        URI uri = new URI(value);
        String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(Locale.ROOT).replaceAll("^\\[|\\]$", "");
        if (!"https".equalsIgnoreCase(uri.getScheme()) || host.isEmpty() ||
            uri.getRawUserInfo() != null || uri.getRawQuery() != null || uri.getRawFragment() != null) {
            throw new IllegalArgumentException("API Base URL 必须是有效的 HTTPS 地址。");
        }
        if ("localhost".equals(host) || host.matches("^(?:.+\\.)?localhost\\.?$") ||
            "metadata.google.internal".equals(host) || "metadata.goog".equals(host) || "metadata.azure.internal".equals(host) ||
            "0.0.0.0".equals(host) || "::".equals(host) || "::1".equals(host) ||
            host.startsWith("0.") || host.startsWith("10.") || host.startsWith("127.") ||
            host.startsWith("169.254.") || host.startsWith("192.168.") ||
            host.matches("^172\\.(?:1[6-9]|2\\d|3[0-1])\\..*") ||
            host.matches("^100\\.(?:6[4-9]|[7-9]\\d|1[0-1]\\d|12[0-7])\\..*") ||
            host.matches("^(?:22[4-9]|2[3-5]\\d)\\..*") ||
            host.matches("^f[cd][0-9a-f]{2}:.*") ||
            host.matches("^fe[89ab][0-9a-f]:.*") ||
            host.matches("^ff[0-9a-f]{2}:.*") ||
            host.matches("^64:ff9b(?::1)?:.*") ||
            host.matches("^100::.*") ||
            host.matches("^2001:db8:.*") ||
            host.matches("^2002:.*") ||
            host.matches("^192\\.0\\.[02]\\..*") ||
            host.matches("^198\\.(?:1[89]|51\\.100)\\..*") ||
            host.matches("^203\\.0\\.113\\..*") ||
            host.startsWith("::ffff:")) {
            throw new IllegalArgumentException("API Base URL 不能指向本机、私有内网或链路本地地址。");
        }
        return value;
    }

    private static boolean isBlockedInetAddress(java.net.InetAddress addr) {
        if (addr.isAnyLocalAddress() || addr.isLoopbackAddress() || addr.isLinkLocalAddress()
            || addr.isSiteLocalAddress() || addr.isMulticastAddress()) {
            return true;
        }
        byte[] raw = addr.getAddress();
        if (raw.length == 4) {
            int a = raw[0] & 0xff;
            int b = raw[1] & 0xff;
            int c = raw[2] & 0xff;
            if (a == 0 || a == 10 || a == 127 || (a == 100 && b >= 64 && b <= 127)
                || (a == 169 && b == 254) || (a == 172 && b >= 16 && b <= 31)
                || (a == 192 && b == 0 && (c == 0 || c == 2))
                || (a == 192 && b == 168)
                || (a == 198 && (b == 18 || b == 19))
                || (a == 198 && b == 51 && c == 100)
                || (a == 203 && b == 0 && c == 113)
                || a >= 224) {
                return true;
            }
        } else if (raw.length == 16) {
            int b0 = raw[0] & 0xff;
            int b1 = raw[1] & 0xff;
            int b2 = raw[2] & 0xff;
            int b3 = raw[3] & 0xff;
            if ((b0 & 0xfe) == 0xfc) return true; // fc00::/7 ULA
            if (b0 == 0x00 && b1 == 0x64 && b2 == 0xff && b3 == 0x9b) return true; // 64:ff9b::/96 & 64:ff9b:1::/48 NAT64
            if (b0 == 0x01 && b1 == 0x00 && b2 == 0x00 && b3 == 0x00 && raw[4] == 0 && raw[5] == 0 && raw[6] == 0 && raw[7] == 0) return true; // 100::/64
            if (b0 == 0x20 && b1 == 0x01 && b2 == 0x0d && b3 == 0xb8) return true; // 2001:db8::/32
            if (b0 == 0x20 && b1 == 0x02) return true; // 2002::/16 6to4
        }
        return false;
    }

    private static void assertPublicHost(String url) throws Exception {
        String host = new URL(url).getHost();
        if (host == null || host.isEmpty()) throw new IOException("语音服务地址无效。");
        for (java.net.InetAddress addr : java.net.InetAddress.getAllByName(host)) {
            if (isBlockedInetAddress(addr)) {
                throw new IOException("语音服务地址解析为私有内网或回环地址，已拒绝连接。");
            }
        }
    }

    private String saveSettings() throws Exception {
        String base = normalizeBaseUrl();
        String enteredKey = apiKeyInput.getText().toString().trim();
        if (!enteredKey.isEmpty()) {
            if (!enteredKey.matches("^[\\x21-\\x7e]{1,1024}$")) {
                throw new IllegalArgumentException("API Key 包含非法字符。");
            }
            securePreferences.setApiKey(enteredKey);
            apiKeyInput.setText("");
            apiKeyInput.setHint(R.string.api_key_saved_hint);
        }
        String key = securePreferences.getApiKey();
        if (key.isEmpty()) throw new IllegalArgumentException("请先填写 API Key。");
        getPreferencesStore().edit().putString("api_base", base).apply();
        return key;
    }

    private void saveAndEnterStudio() {
        try {
            saveSettings();
            getPreferencesStore().edit().putBoolean("onboarding_complete",true).apply();
            setStatus("API 配置已加密保存在本机。",false);
            showStudio(true);
        } catch(Exception error) {
            setStatus(error.getMessage(),true);
        }
    }

    private void clearApiKey() {
        try {
            securePreferences.clearApiKey();
            getPreferencesStore().edit().putBoolean("onboarding_complete", false).apply();
            apiKeyInput.setText("");
            apiKeyInput.setHint(R.string.api_key_hint);
            showStudio(false);
            setStatus("本机保存的 API Key 已清除。", false);
        } catch (Exception error) {
            setStatus("清除 API Key 失败。", true);
        }
    }

    private void chooseCloneSample() {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("audio/*");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(intent, PICK_AUDIO_REQUEST);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == EXPORT_SUBTITLES_REQUEST) {
            byte[] subtitles = pendingSubtitles;
            pendingSubtitles = null;
            if (resultCode == RESULT_OK && data != null && data.getData() != null && subtitles != null) {
                Uri target = data.getData();
                executor.execute(() -> {
                    try (OutputStream output = getContentResolver().openOutputStream(target)) {
                        if (output == null) throw new IOException("无法写入字幕文件。");
                        output.write(subtitles);
                        runIfAlive(() -> setStatus("SRT 字幕已导出。", false));
                    } catch (Exception error) {
                        runIfAlive(() -> setStatus(errorMessage(error), true));
                    }
                });
            }
            return;
        }
        if (requestCode == EXPORT_AUDIO_REQUEST) {
            Uri source = pendingDownloadUri;
            pendingDownloadUri = null;
            if (resultCode != RESULT_OK || data == null || data.getData() == null || source == null) return;
            Uri target = data.getData();
            executor.execute(() -> {
                try (InputStream input = getContentResolver().openInputStream(source); OutputStream output = getContentResolver().openOutputStream(target)) {
                    if (input == null || output == null) throw new IOException("无法读写音频文件。");
                    byte[] buffer = new byte[8192];
                    int count;
                    while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
                    runIfAlive(() -> Toast.makeText(this, "音频已下载", Toast.LENGTH_SHORT).show());
                } catch (Exception error) {
                    runIfAlive(() -> Toast.makeText(this, "下载失败：" + errorMessage(error), Toast.LENGTH_LONG).show());
                }
            });
            return;
        }
        if (requestCode == EXPORT_SELECTED_ZIP_REQUEST) {
            List<MobileStore.Generation> batch = new ArrayList<>(pendingBulkExportItems);
            pendingBulkExportItems.clear();
            if (resultCode != RESULT_OK || data == null || data.getData() == null || batch.isEmpty()) return;
            Uri target = data.getData();
            executor.execute(() -> {
                try (OutputStream output = getContentResolver().openOutputStream(target)) {
                    if (output == null) throw new IOException("无法创建导出 ZIP 文件。");
                    int count = WorkspaceArchive.exportSelectedAudioZip(output, batch, getContentResolver());
                    runIfAlive(() -> Toast.makeText(this, "已批量导出 " + count + " 条音频到 ZIP", Toast.LENGTH_SHORT).show());
                } catch (Exception error) {
                    runIfAlive(() -> Toast.makeText(this, "批量导出失败：" + errorMessage(error), Toast.LENGTH_LONG).show());
                }
            });
            return;
        }
        if (resultCode != RESULT_OK || data == null || data.getData() == null) return;
        if (requestCode == EXPORT_BACKUP_REQUEST) {
            Uri target=data.getData();executor.execute(()->{try(OutputStream output=getContentResolver().openOutputStream(target)){if(output==null)throw new IOException("无法创建备份文件。");WorkspaceArchive.exportZip(output,mobileStore,getContentResolver(),getPreferencesStore());getPreferencesStore().edit().putLong("last_backup_at",System.currentTimeMillis()).apply();runIfAlive(()->{loadWorkspacePage();Toast.makeText(this,"ZIP 工作区备份已导出",Toast.LENGTH_SHORT).show();});}catch(Exception error){runIfAlive(()->Toast.makeText(this,"导出失败："+errorMessage(error),Toast.LENGTH_LONG).show());}});
            return;
        }
        if (requestCode == IMPORT_BACKUP_REQUEST) {
            Uri source=data.getData();new AlertDialog.Builder(this).setTitle("导入备份").setMessage("将以合并方式恢复备份（兼容桌面/Web 与手机备份），现有数据不会被覆盖。继续？").setNegativeButton("取消",null).setPositiveButton("合并恢复",(d,w)->executor.execute(()->{try(InputStream input=getContentResolver().openInputStream(source)){if(input==null)throw new IOException("无法读取备份文件。");WorkspaceArchive.importZip(input,getCacheDir(),getFilesDir(),mobileStore,getContentResolver(),getPreferencesStore());runIfAlive(()->{refreshProjectSpinner();refreshStudioVoices(null);loadWorkspacePage();Toast.makeText(this,"备份已合并恢复",Toast.LENGTH_SHORT).show();});}catch(Exception error){runIfAlive(()->Toast.makeText(this,"恢复失败："+errorMessage(error),Toast.LENGTH_LONG).show());}})).show();
            return;
        }
        if (requestCode != PICK_AUDIO_REQUEST) return;
        Uri selectedSample = data.getData();
        try {
            getContentResolver().takePersistableUriPermission(selectedSample, Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (SecurityException ignored) { }
        prepareCloneSample(selectedSample,displayName(selectedSample));
    }

    private String displayName(Uri uri) {
        try (Cursor cursor = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                String name = cursor.getString(0);
                if (name != null && !name.isEmpty()) return name;
            }
        } catch (Exception ignored) { }
        return "已选择音频样本";
    }

    private void generateSelected(boolean instant){
        if(progressBar.getVisibility()==View.VISIBLE)return;
        if(selectedVoiceOption==null){setStatus("请先选择音色。",true);return;}String text=textInput.getText().toString().trim();if(text.isEmpty()||text.length()>16000){setStatus("请输入 1–16000 字的播报文本。",true);return;}
        rememberVoice(selectedVoiceOption.id);if(instant&&selectedVoiceOption.streaming)streamVoiceAudio(selectedVoiceOption,text,directionInput.getText().toString().trim());else requestVoiceAudio(selectedVoiceOption,text,directionInput.getText().toString().trim(),instant?"wav":formatSpinner.getSelectedItemPosition()==1?"mp3":"wav",false,instant);
    }

    private void streamVoiceAudio(VoiceCatalog.VoiceOption voice,String text,String direction){
        final String key,base;try{key=saveSettings();base=normalizeBaseUrl();}catch(Exception error){setStatus(error.getMessage(),true);return;}final long startedAt=System.currentTimeMillis();final String generationId=java.util.UUID.randomUUID().toString();MobileStore.Generation running=new MobileStore.Generation();running.id=generationId;running.projectId=currentProject==null?"":currentProject.id;running.text=text;running.direction=direction;running.voiceId=voice.id;running.voiceName=voice.name;running.mode=voice.kind;running.source=voice.origin;running.model=modelForVoice(voice);running.format="pcm16";running.status="running";running.createdAt=startedAt;mobileStore.addGeneration(running);final long session=streamSessionId.incrementAndGet();streamingActive=true;instantPreviewButton.setText("关闭即时试听");setBusy(true,"正在建立低延迟音频流…");
        executor.execute(()->{ByteArrayOutputStream pcm=new ByteArrayOutputStream();HttpURLConnection connection=null;try{
            JSONObject payload=buildPayloadForVoice(voice,text,direction,"pcm16");payload.getJSONObject("audio").put("format","pcm16");payload.put("stream",true);byte[] body=payload.toString().getBytes(StandardCharsets.UTF_8);
            assertPublicHost(base+"/chat/completions");
            if(!streamingActive||streamSessionId.get()!=session){safeRemoveGeneration(generationId);return;}
            connection=(HttpURLConnection)new URL(base+"/chat/completions").openConnection();activeStreamConnection=connection;connection.setInstanceFollowRedirects(false);connection.setRequestMethod("POST");connection.setConnectTimeout(20_000);connection.setReadTimeout(180_000);connection.setDoOutput(true);connection.setRequestProperty("Content-Type","application/json; charset=utf-8");connection.setRequestProperty("Accept","text/event-stream");connection.setRequestProperty("api-key",key);connection.setFixedLengthStreamingMode(body.length);try(OutputStream out=connection.getOutputStream()){out.write(body);}int code=connection.getResponseCode();if(code<200||code>=300)throw new IOException(friendlyError(code));
            int min=AudioTrack.getMinBufferSize(24000,AudioFormat.CHANNEL_OUT_MONO,AudioFormat.ENCODING_PCM_16BIT);
            AudioTrack track=new AudioTrack.Builder().setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()).setAudioFormat(new AudioFormat.Builder().setSampleRate(24000).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build()).setBufferSizeInBytes(Math.max(min,48000)).setTransferMode(AudioTrack.MODE_STREAM).build();
            synchronized(streamLock){if(!streamingActive||streamSessionId.get()!=session){track.release();safeRemoveGeneration(generationId);return;}streamTrack=track;track.play();}
            final int maxStreamPcmBytes = 64 * 1024 * 1024;
            String contentType=connection.getContentType()==null?"":connection.getContentType();if(contentType.contains("application/json")){JSONObject response=new JSONObject(new String(readStream(connection.getInputStream()),StandardCharsets.UTF_8));String encoded=optNonNull(response.getJSONArray("choices").getJSONObject(0).getJSONObject("message").getJSONObject("audio"),"data","");if(!encoded.isEmpty()){byte[] bytes=Base64.decode(encoded,Base64.DEFAULT);if(pcm.size()+bytes.length>maxStreamPcmBytes)throw new IOException("流式音频超过大小限制。");pcm.write(bytes);writeStreamChunk(session,bytes);}}else try(BufferedReader reader=new BufferedReader(new InputStreamReader(connection.getInputStream(),StandardCharsets.UTF_8))){String line;while(streamingActive&&streamSessionId.get()==session&&(line=reader.readLine())!=null){if(!line.startsWith("data:"))continue;String raw=line.substring(5).trim();if(raw.isEmpty()||"[DONE]".equals(raw))continue;try{JSONObject chunk=new JSONObject(raw);String encoded=optNonNull(chunk.getJSONArray("choices").getJSONObject(0).getJSONObject("delta").getJSONObject("audio"),"data","");if(!encoded.isEmpty()){byte[] bytes=Base64.decode(encoded,Base64.DEFAULT);if(pcm.size()+bytes.length>maxStreamPcmBytes)throw new IOException("流式音频超过大小限制。");pcm.write(bytes);writeStreamChunk(session,bytes);}}catch(IOException limitError){throw limitError;}catch(Exception ignored){}}}
            if(!streamingActive||streamSessionId.get()!=session){safeRemoveGeneration(generationId);return;}if(pcm.size()==0)throw new IOException("流式响应结束，但没有收到音频数据。");byte[] wav=pcm16ToWav(pcm.toByteArray(),24000);Uri saved=saveAudio(wav,"wav",voice.name,text);MobileStore.Generation record=running;record.format="wav";record.uri=saved.toString();record.fileName=displayName(saved);record.status="completed";record.size=wav.length;record.elapsedMs=System.currentTimeMillis()-startedAt;record.durationMs=pcm.size()*1000L/(24000*2);safeAddGeneration(record);runIfAlive(()->{currentAudioUri=saved;showResultMetadata("wav",wav.length);setStatus("试听完成，WAV 已保存。",false);loadRecentVersions();});
        }catch(Exception error){if(streamingActive&&streamSessionId.get()==session){MobileStore.Generation failed=running;failed.status="failed";failed.error=errorMessage(error);failed.elapsedMs=System.currentTimeMillis()-startedAt;safeAddGeneration(failed);runIfAlive(()->setStatus(errorMessage(error),true));}else safeRemoveGeneration(generationId);}
        finally{if(connection!=null){try{connection.disconnect();}catch(Exception ignored){}}if(streamSessionId.get()==session){releaseStream();runIfAlive(()->{if(streamSessionId.get()==session){streamingActive=false;instantPreviewButton.setText(R.string.instant_preview);setBusy(false,null);}});}}});
    }

    private void writeStreamChunk(long session, byte[] bytes) {
        synchronized (streamLock) {
            if (streamingActive && streamSessionId.get() == session && streamTrack != null) {
                try { streamTrack.write(bytes, 0, bytes.length); } catch (Exception ignored) {}
            }
        }
    }

    private void stopInstantPreview(){streamSessionId.incrementAndGet();streamingActive=false;releaseStream();instantPreviewButton.setText(R.string.instant_preview);setBusy(false,null);setStatus("即时试听已关闭。",false);}
    private void releaseStream(){
        synchronized(streamLock){
            if(streamTrack!=null){
                try{streamTrack.stop();}catch(Exception ignored){}
                try{streamTrack.release();}catch(Exception ignored){}
                streamTrack=null;
            }
        }
        final HttpURLConnection conn=activeStreamConnection;
        activeStreamConnection=null;
        if(conn!=null){
            if(Looper.myLooper()==Looper.getMainLooper()){
                new Thread(()->{try{conn.disconnect();}catch(Exception ignored){}},"shengyu-stream-close").start();
            }else{
                try{conn.disconnect();}catch(Exception ignored){}
            }
        }
    }
    private byte[] pcm16ToWav(byte[] pcm,int sampleRate)throws Exception{ByteArrayOutputStream out=new ByteArrayOutputStream();int data=pcm.length;writeAscii(out,"RIFF");writeLe32(out,36+data);writeAscii(out,"WAVEfmt ");writeLe32(out,16);writeLe16(out,1);writeLe16(out,1);writeLe32(out,sampleRate);writeLe32(out,sampleRate*2);writeLe16(out,2);writeLe16(out,16);writeAscii(out,"data");writeLe32(out,data);out.write(pcm);return out.toByteArray();}
    private void writeAscii(ByteArrayOutputStream out,String value)throws Exception{out.write(value.getBytes(StandardCharsets.US_ASCII));}private void writeLe32(ByteArrayOutputStream out,int value){out.write(value&255);out.write(value>>8&255);out.write(value>>16&255);out.write(value>>24&255);}private void writeLe16(ByteArrayOutputStream out,int value){out.write(value&255);out.write(value>>8&255);}

    private void requestVoiceAudio(VoiceCatalog.VoiceOption voice,String text,String direction,String format,boolean previewOnly,boolean instant){
        final String key,base;try{key=saveSettings();base=normalizeBaseUrl();}catch(Exception error){setStatus(error.getMessage(),true);return;}
        final long startedAt=System.currentTimeMillis();final MobileStore.Generation running=new MobileStore.Generation();if(!previewOnly){running.id=java.util.UUID.randomUUID().toString();running.projectId=currentProject==null?"":currentProject.id;running.text=text;running.direction="design".equals(voice.kind)?voice.description:direction;running.voiceId=voice.id;running.voiceName=voice.name;running.mode=voice.kind;running.source=voice.origin;running.model=modelForVoice(voice);running.format=format;running.status="running";running.createdAt=startedAt;mobileStore.addGeneration(running);}setBusy(true,previewOnly?"正在准备试听…":instant?"正在生成完整试听…":"正在合成这段声音…");
        executor.execute(()->{
            MobileStore.Generation record=null;
            try{
                JSONObject payload=buildPayloadForVoice(voice,text,direction,format);HttpResult result=requestWithRetry(base+"/chat/completions",key,payload.toString());if(result.code<200||result.code>=300)throw new IOException(friendlyError(result.code));
                JSONObject body=new JSONObject(result.body);String data=body.getJSONArray("choices").getJSONObject(0).getJSONObject("message").getJSONObject("audio").getString("data");byte[] audio=Base64.decode(data,Base64.DEFAULT);
                if(previewOnly){Uri uri=savePreviewAudio(audio,format,voice.id);if(voice.id.startsWith("system-"))getPreferencesStore().edit().putString("preview_"+voice.id,uri.toString()).apply();else if(!activityDestroyed){try{mobileStore.setPreviewUri(voice.id,uri.toString());}catch(Exception ignored){}}runIfAlive(()->{currentAudioUri=uri;currentAudioFormat=format;startPlayback(uri);setStatus("试听已生成并播放。",false);refreshStudioVoices(voice.id);});return;}
                Uri saved=saveAudio(audio,format,voice.name,text);record=running;record.uri=saved.toString();record.fileName=displayName(saved);record.status="completed";record.usage=body.optJSONObject("usage")==null?"":body.optJSONObject("usage").toString();record.size=audio.length;record.elapsedMs=System.currentTimeMillis()-startedAt;record.durationMs=audioDuration(saved);safeAddGeneration(record);
                runIfAlive(()->{currentAudioUri=saved;showResult(saved,format,audio.length);if(instant)setStatus("试听已生成并播放，同时保存到最近版本。",false);loadRecentVersions();notifyGenerationDone("声屿 · 音频生成完成",voice.name+" 的音频已保存到最近版本。");});
            }catch(Exception error){
                if(!previewOnly){MobileStore.Generation failed=running;failed.status="failed";failed.error=errorMessage(error);failed.elapsedMs=System.currentTimeMillis()-startedAt;safeAddGeneration(failed);}runIfAlive(()->{setStatus(errorMessage(error),true);loadRecentVersions();});
            }finally{runIfAlive(()->setBusy(false,null));}
        });
    }

    private JSONObject buildPayloadForVoice(VoiceCatalog.VoiceOption voice,String text,String direction,String format)throws Exception{
        JSONArray messages=new JSONArray();JSONObject audio=new JSONObject().put("format",format);String model=modelForVoice(voice);
        if("design".equals(voice.kind)){
            String baseDesc=voice.value.isEmpty()?voice.description:voice.value;
            String fullDesc=direction.isEmpty()?baseDesc:baseDesc+"\n演绎要求："+direction;
            messages.put(message("user",fullDesc));
            messages.put(message("assistant",text));
            audio.put("optimize_text_preview",false);
        }
        else if("clone".equals(voice.kind)){if(!direction.isEmpty())messages.put(message("user",direction));messages.put(message("assistant",text));audio.put("voice",cloneVoiceDataUrl(Uri.parse(voice.sampleUri)));}
        else{if(!direction.isEmpty())messages.put(message("user",direction));messages.put(message("assistant",text));audio.put("voice",voice.providerVoiceId);}
        return new JSONObject().put("model",model).put("messages",messages).put("audio",audio);
    }

    private String modelForVoice(VoiceCatalog.VoiceOption voice){return "design".equals(voice.kind)?"mimo-v2.5-tts-voicedesign":"clone".equals(voice.kind)?"mimo-v2.5-tts-voiceclone":"mimo-v2.5-tts";}
    private String cloneVoiceDataUrl(Uri uri)throws Exception{
        byte[] bytes = readAllBytes(uri);
        if (bytes.length == 0 || ((bytes.length + 2L) / 3L) * 4L > MAX_CLONE_BASE64_BYTES) {
            throw new IllegalArgumentException("克隆样本转换为 Base64 后不能超过 10 MB。");
        }
        String mime;
        if (isWav(bytes)) mime = "audio/wav";
        else if (isMp3(bytes)) mime = "audio/mpeg";
        else throw new IllegalArgumentException("克隆样本仅支持真实的 MP3 或 WAV 文件。");
        return "data:" + mime + ";base64," + Base64.encodeToString(bytes, Base64.NO_WRAP);
    }

    private Uri savePreviewAudio(byte[] bytes,String format,String voiceId)throws Exception{
        File dir=new File(getFilesDir(),"previews");if(!dir.exists()&&!dir.mkdirs())throw new IOException("无法创建试听缓存目录。");File file=new File(dir,safeName(voiceId)+("mp3".equals(format)?".mp3":".wav"));try(OutputStream output=new java.io.FileOutputStream(file)){output.write(bytes);}return Uri.fromFile(file);
    }

    private long audioDuration(Uri uri){
        MediaMetadataRetriever retriever=new MediaMetadataRetriever();try{retriever.setDataSource(this,uri);String value=retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);return value==null?0:Long.parseLong(value);}catch(Exception ignored){return 0;}finally{try{retriever.release();}catch(Exception ignored){}}
    }

    private void loadRecentVersions(){
        recentVersionsContainer.removeAllViews();
        MobileStore.GenerationFilter filter=new MobileStore.GenerationFilter();
        filter.status="completed";
        if(currentProject!=null&&!currentProject.id.isEmpty())filter.projectId=currentProject.id;
        List<MobileStore.Generation> items=mobileStore.listGenerations(filter);if(items.size()>8)items=items.subList(0,8);recentVersionsEmpty.setVisibility(items.isEmpty()?View.VISIBLE:View.GONE);
        float d = getResources().getDisplayMetrics().density;
        for(MobileStore.Generation item:items){
            LinearLayout row=new LinearLayout(this);row.setOrientation(LinearLayout.VERTICAL);
            row.setBackground(roundedSurface(getColor(R.color.surface_muted),getColor(R.color.border),11));
            int p=(int)(10*d);row.setPadding(p,p,p,p);
            LinearLayout.LayoutParams rlp=new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT,LinearLayout.LayoutParams.WRAP_CONTENT);
            rlp.setMargins(0,0,0,(int)(8*d));row.setLayoutParams(rlp);
            CheckBox select=new CheckBox(this);
            String dur=item.durationMs>0?String.format(Locale.getDefault()," · %.1fs",item.durationMs/1000f):"";
            select.setText(item.voiceName+" · "+item.format.toUpperCase(Locale.ROOT)+dur+" · "+new SimpleDateFormat("HH:mm",Locale.getDefault()).format(new Date(item.createdAt)));
            select.setChecked(comparisonIds.contains(item.id));
            select.setOnCheckedChangeListener((button,checked)->{if(checked){if(comparisonIds.size()>=2){button.setChecked(false);Toast.makeText(this,"最多选择 2 个版本",Toast.LENGTH_SHORT).show();return;}comparisonIds.add(item.id);}else comparisonIds.remove(item.id);renderComparison();});
            row.addView(select);
            if(item.text!=null&&!item.text.trim().isEmpty()){
                TextView excerpt=new TextView(this);
                excerpt.setText(item.text.trim());
                excerpt.setMaxLines(2);
                excerpt.setEllipsize(android.text.TextUtils.TruncateAt.END);
                excerpt.setTextColor(getColor(R.color.muted));
                excerpt.setTextSize(12);
                excerpt.setPadding((int)(6*d),0,(int)(6*d),(int)(6*d));
                excerpt.setOnClickListener(v->showGenerationDetail(item));
                row.addView(excerpt);
            }
            LinearLayout actions=new LinearLayout(this);actions.setOrientation(LinearLayout.HORIZONTAL);
            Button play=new Button(this);play.setText(R.string.play_audio);play.setTextSize(11);play.setAllCaps(false);play.setOnClickListener(v->startPlayback(Uri.parse(item.uri)));
            Button detail=new Button(this);detail.setText("详情");detail.setTextSize(11);detail.setAllCaps(false);detail.setOnClickListener(v->showGenerationDetail(item));
            Button copy=new Button(this);copy.setText(R.string.copy_configuration);copy.setTextSize(11);copy.setAllCaps(false);copy.setOnClickListener(v->copyGenerationConfiguration(item));
            Button download=new Button(this);download.setText(R.string.download);download.setTextSize(11);download.setAllCaps(false);download.setOnClickListener(v->requestDownload(Uri.parse(item.uri),item.format,item.fileName));
            Button regenerate=new Button(this);regenerate.setText(R.string.studio_regenerate);regenerate.setTextSize(11);regenerate.setAllCaps(false);regenerate.setOnClickListener(v->regenerateGeneration(item));
            actions.addView(play,new LinearLayout.LayoutParams(0,LinearLayout.LayoutParams.WRAP_CONTENT,1));
            actions.addView(detail,new LinearLayout.LayoutParams(0,LinearLayout.LayoutParams.WRAP_CONTENT,1));
            actions.addView(copy,new LinearLayout.LayoutParams(0,LinearLayout.LayoutParams.WRAP_CONTENT,1.1f));
            actions.addView(download,new LinearLayout.LayoutParams(0,LinearLayout.LayoutParams.WRAP_CONTENT,1));
            actions.addView(regenerate,new LinearLayout.LayoutParams(0,LinearLayout.LayoutParams.WRAP_CONTENT,1.1f));
            row.addView(actions);recentVersionsContainer.addView(row);
        }
        renderComparison();
        applyAppearance();
    }

    private void regenerateGeneration(MobileStore.Generation item){
        VoiceCatalog.VoiceOption voice=null;
        for(VoiceCatalog.VoiceOption candidate:VoiceCatalog.all(mobileStore,getPreferencesStore()))if(candidate.id.equals(item.voiceId)){voice=candidate;break;}
        if(voice==null){Toast.makeText(this,"该版本对应的音色已不存在，请到音色库重新选择。",Toast.LENGTH_LONG).show();return;}
        chooseVoice(voice.id);
        textInput.setText(item.text);
        directionInput.setText(item.direction);
        formatSpinner.setSelection("mp3".equals(item.format)?1:0);
        generateSelected(false);
    }

    private void copyGenerationConfiguration(MobileStore.Generation item){
        textInput.setText(item.text);directionInput.setText(item.direction);formatSpinner.setSelection("mp3".equals(item.format)?1:0);chooseVoice(item.voiceId);Toast.makeText(this,"配置已复制",Toast.LENGTH_SHORT).show();
    }

    private void renderComparison(){
        abCompareContainer.removeAllViews();if(comparisonIds.size()!=2){abCompareContainer.setVisibility(View.GONE);return;}abCompareContainer.setVisibility(View.VISIBLE);
        LinearLayout header=new LinearLayout(this);header.setOrientation(LinearLayout.HORIZONTAL);header.setGravity(android.view.Gravity.CENTER_VERTICAL);TextView title=new TextView(this);title.setText("A / B 对比 · 让耳朵做最后的决定");title.setTextColor(getColor(R.color.ink));title.setTextSize(15);title.setTypeface(null,android.graphics.Typeface.BOLD);LinearLayout.LayoutParams titleParams=new LinearLayout.LayoutParams(0,LinearLayout.LayoutParams.WRAP_CONTENT,1f);header.addView(title,titleParams);Button close=new Button(this);close.setText(R.string.ab_close);close.setAllCaps(false);close.setTextColor(getColor(R.color.error));close.setOnClickListener(v->{comparisonIds.clear();renderComparison();});header.addView(close,new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT,LinearLayout.LayoutParams.WRAP_CONTENT));abCompareContainer.addView(header);List<MobileStore.Generation> all=mobileStore.listGenerations(false,"");int index=0;for(String id:comparisonIds)for(MobileStore.Generation item:all)if(item.id.equals(id)){Button button=new Button(this);button.setText((index++==0?"A · ":"B · ")+item.voiceName);button.setAllCaps(false);button.setOnClickListener(v->startPlayback(Uri.parse(item.uri)));abCompareContainer.addView(button);break;}
    }

    private JSONObject message(String role, String content) throws JSONException {
        return new JSONObject().put("role", role).put("content", content);
    }

    private String cloneVoiceDataUrl() throws Exception {
        byte[] bytes = readAllBytes(cloneSampleUri);
        if (bytes.length == 0 || ((bytes.length + 2L) / 3L) * 4L > MAX_CLONE_BASE64_BYTES) {
            throw new IllegalArgumentException("克隆样本转换为 Base64 后不能超过 10 MB。");
        }
        String mime;
        if (isWav(bytes)) mime = "audio/wav";
        else if (isMp3(bytes)) mime = "audio/mpeg";
        else throw new IllegalArgumentException("克隆样本仅支持真实的 MP3 或 WAV 文件。");
        return "data:" + mime + ";base64," + Base64.encodeToString(bytes, Base64.NO_WRAP);
    }

    private byte[] readAllBytes(Uri uri) throws Exception {
        try (InputStream input = getContentResolver().openInputStream(uri); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            if (input == null) throw new IOException("无法读取授权样本。");
            byte[] buffer = new byte[8192];
            int read;
            while ((read = input.read(buffer)) >= 0) {
                output.write(buffer, 0, read);
                if (output.size() > 8 * 1024 * 1024) throw new IllegalArgumentException("授权样本过大，请选择更短的音频。");
            }
            return output.toByteArray();
        }
    }

    private boolean isWav(byte[] bytes) {
        return bytes.length >= 12 && bytes[0] == 'R' && bytes[1] == 'I' && bytes[2] == 'F' && bytes[3] == 'F' && bytes[8] == 'W' && bytes[9] == 'A' && bytes[10] == 'V' && bytes[11] == 'E';
    }

    private boolean isMp3(byte[] bytes) {
        return (bytes.length >= 3 && bytes[0] == 'I' && bytes[1] == 'D' && bytes[2] == '3')
            || (bytes.length >= 2 && (bytes[0] & 0xff) == 0xff && (bytes[1] & 0xe0) == 0xe0);
    }

    private HttpResult requestWithRetry(String url, String key, String body) throws Exception {
        HttpResult last = null;
        for (int attempt = 0; attempt < 3; attempt++) {
            last = request(url, "POST", key, body);
            if (last.code >= 200 && last.code < 300) return last;
            if (last.code != 429 && last.code != 500 && last.code != 502 && last.code != 503 && last.code != 504) return last;
            Thread.sleep(500L * (1L << attempt));
        }
        return last;
    }

    private HttpResult request(String url, String method, String key, String body) throws Exception {
        assertPublicHost(url);
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setInstanceFollowRedirects(false);
        try {
            connection.setRequestMethod(method);
            connection.setConnectTimeout(20_000);
            connection.setReadTimeout(180_000);
            connection.setRequestProperty("Accept", "application/json");
            connection.setRequestProperty("api-key", key);
            if (body != null) {
                byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                connection.setFixedLengthStreamingMode(bytes.length);
                try (OutputStream output = connection.getOutputStream()) { output.write(bytes); }
            }
            int code = connection.getResponseCode();
            InputStream stream = code >= 200 && code < 400 ? connection.getInputStream() : connection.getErrorStream();
            String responseBody = stream == null ? "" : new String(readStream(stream), StandardCharsets.UTF_8);
            return new HttpResult(code, responseBody);
        } finally {
            connection.disconnect();
        }
    }

    private byte[] readStream(InputStream input) throws IOException {
        try (InputStream source = input; ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int read;
            while ((read = source.read(buffer)) != -1) {
                if (output.size() + read > 32 * 1024 * 1024) throw new IOException("语音服务响应超过大小限制。");
                output.write(buffer, 0, read);
            }
            return output.toByteArray();
        }
    }

    private Uri saveAudio(byte[] bytes, String format, String voiceName, String text) throws Exception {
        String mime = "mp3".equals(format) ? "audio/mpeg" : "audio/wav";
        String filename = WorkspaceArchive.readableAudioFilename(voiceName, text, System.currentTimeMillis(), format, null);
        ContentValues values = new ContentValues();
        values.put(MediaStore.Audio.Media.DISPLAY_NAME, filename);
        values.put(MediaStore.Audio.Media.MIME_TYPE, mime);
        values.put(MediaStore.Audio.Media.RELATIVE_PATH, Environment.DIRECTORY_MUSIC + "/ShengYu");
        values.put(MediaStore.Audio.Media.IS_PENDING, 1);
        ContentResolver resolver = getContentResolver();
        Uri uri = resolver.insert(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, values);
        if (uri == null) throw new IOException("无法创建手机音频文件。");
        try {
            try (OutputStream output = resolver.openOutputStream(uri)) {
                if (output == null) throw new IOException("无法写入手机音频文件。");
                output.write(bytes);
            }
            values.clear();
            values.put(MediaStore.Audio.Media.IS_PENDING, 0);
            resolver.update(uri, values, null, null);
            return uri;
        } catch (Exception error) {
            resolver.delete(uri, null, null);
            throw error;
        }
    }

    private void showResult(Uri uri, String format, int bytes) {
        showResultMetadata(format,bytes);
        startPlayback(uri);
    }

    private void showResultMetadata(String format,int bytes){
        currentAudioFormat = format == null || format.isEmpty() ? "wav" : format;
        if (currentResultCard != null) currentResultCard.setVisibility(View.VISIBLE);
        resultTitle.setText(R.string.result_saved);
        resultMeta.setText(String.format(Locale.getDefault(), "%s · %.2f MB", format.toUpperCase(Locale.ROOT), bytes / 1024f / 1024f));
        playButton.setEnabled(true);
        shareButton.setEnabled(true);
        setStatus("生成完成，可直接播放或分享。", false);
    }

    private final Runnable playerProgressTick = new Runnable() {
        @Override public void run() {
            if (player == null) return;
            try {
                int dur = Math.max(0, player.getDuration());
                int pos = Math.max(0, player.getCurrentPosition());
                if (!seekingPlayerBar && playerBarSeekbar != null) {
                    playerBarSeekbar.setMax(Math.max(1, dur));
                    playerBarSeekbar.setProgress(Math.min(pos, Math.max(1, dur)));
                }
                if (playerBarTime != null) playerBarTime.setText(formatClock(pos) + " / " + formatClock(dur));
                if (player.isPlaying()) handler.postDelayed(this, 200);
            } catch (Exception ignored) {}
        }
    };

    private String formatClock(int ms) {
        int sec = Math.max(0, ms / 1000);
        return String.format(Locale.US, "%d:%02d", sec / 60, sec % 60);
    }

    private void cyclePlaybackSpeed() {
        playbackSpeedIndex = (playbackSpeedIndex + 1) % PLAYBACK_SPEEDS.length;
        float speed = PLAYBACK_SPEEDS[playbackSpeedIndex];
        if (playerBarSpeed != null) playerBarSpeed.setText((speed == Math.floor(speed) ? String.valueOf((int) speed) : String.valueOf(speed)) + "×");
        applyPlaybackSpeed();
    }

    private void applyPlaybackSpeed() {
        if (player == null) return;
        try {
            boolean wasPlaying = player.isPlaying();
            player.setPlaybackParams(player.getPlaybackParams().setSpeed(PLAYBACK_SPEEDS[playbackSpeedIndex]));
            if (!wasPlaying) player.pause();
        } catch (Exception ignored) {}
    }

    private void togglePlayback() {
        if (currentAudioUri == null && player == null) return;
        if (player != null && !playerPrepared) return;
        if (player != null && player.isPlaying()) {
            player.pause();
            handler.removeCallbacks(playerProgressTick);
            playButton.setText(R.string.play_audio);
            if (playerBarPlayPause != null) playerBarPlayPause.setText(R.string.play_audio);
        } else if (player != null) {
            applyPlaybackSpeed();
            player.start();
            handler.post(playerProgressTick);
            playButton.setText(R.string.pause_audio);
            if (playerBarPlayPause != null) playerBarPlayPause.setText(R.string.pause_audio);
        } else if (currentAudioUri != null) {
            startPlayback(currentAudioUri);
        }
    }

    private void startPlayback(Uri uri) {
        stopAllPlayback();
        currentAudioUri = uri;
        playerPrepared = false;
        playButton.setEnabled(false);
        stopPreviewButton.setVisibility(View.VISIBLE);
        if (playerBar != null) {
            playerBar.setVisibility(View.VISIBLE);
            playerBarPlayPause.setEnabled(false);
            playerBarPlayPause.setText(R.string.pause_audio);
            playerBarTime.setText("0:00 / 0:00");
            playerBarSeekbar.setEnabled(false);
            playerBarSeekbar.setProgress(0);
        }
        player = new MediaPlayer();
        try {
            player.setDataSource(this, uri);
            player.setOnPreparedListener(mediaPlayer -> {
                if (activityDestroyed || player != mediaPlayer) return;
                playerPrepared = true;
                playButton.setEnabled(true);
                if (playerBarPlayPause != null) playerBarPlayPause.setEnabled(true);
                if (playerBarSeekbar != null) playerBarSeekbar.setEnabled(true);
                applyPlaybackSpeed();
                mediaPlayer.start();
                playButton.setText(R.string.pause_audio);
                if (playerBarPlayPause != null) playerBarPlayPause.setText(R.string.pause_audio);
                handler.removeCallbacks(playerProgressTick);
                handler.post(playerProgressTick);
            });
            player.setOnCompletionListener(mediaPlayer -> {
                playButton.setText(R.string.play_audio);
                releasePlayer();
            });
            player.setOnErrorListener((mp, what, extra) -> {
                releasePlayer();
                setStatus("音频播放出错，请确认文件未被外部删除。", true);
                return true;
            });
            player.prepareAsync();
        } catch (Exception error) {
            releasePlayer();
            playButton.setEnabled(false);
            setStatus("音频已保存，但播放器无法打开它。", true);
        }
    }

    private void setBusy(boolean busy, String message) {
        progressBar.setVisibility(busy ? View.VISIBLE : View.GONE);
        setupProgressBar.setVisibility(busy ? View.VISIBLE : View.GONE);
        generateButton.setEnabled(!busy);
        instantPreviewButton.setEnabled(!busy||streamingActive);
        previewVoiceButton.setEnabled(!busy&&selectedVoiceOption!=null);previewDesignButton.setEnabled(!busy&&designWarning.getVisibility()!=View.VISIBLE);previewCloneButton.setEnabled(!busy&&cloneSampleUri!=null&&consentCheck.isChecked()&&!clonePreviewTextInput.getText().toString().trim().isEmpty());saveDesignButton.setEnabled(!busy&&designWarning.getVisibility()!=View.VISIBLE);saveCloneButton.setEnabled(!busy);
        saveTestButton.setEnabled(!busy);
        if (message != null) setStatus(message, false);
    }

    private void setStatus(String message, boolean error) {
        statusText.setText(message == null ? "" : message);
        statusText.setTextColor(getColor(error ? R.color.error : R.color.muted));
        setupStatusText.setText(message == null ? "" : message);
        setupStatusText.setTextColor(getColor(error ? R.color.error : R.color.muted));
    }

    private String errorMessage(Exception error) {
        if (error instanceof java.net.SocketTimeoutException) return "请求超时，请检查网络后重试。";
        if (error instanceof java.net.UnknownHostException) return "无法连接语音服务，请检查手机网络。";
        return error.getMessage() == null ? "请求语音服务失败，请稍后重试。" : error.getMessage();
    }

    private String friendlyError(int status) {
        switch (status) {
            case 400: return "请求参数不符合接口要求。";
            case 401: return "API Key 无效或与 Base URL 不匹配。";
            case 402: return "账户余额或套餐额度不足。";
            case 403: return "当前 API Key 无权访问该模型。";
            case 421: return "内容被安全策略拦截，请调整文本或音频样本。";
            case 429: return "请求过于频繁或额度已用尽，请稍后重试。";
            case 500: case 502: case 503: case 504: return "语音服务暂时异常，请稍后重试。";
            default: return "请求失败（" + status + "）。";
        }
    }

    private void releasePlayer() {
        handler.removeCallbacks(playerProgressTick);
        playerPrepared = false;
        if (player != null) {
            try { player.release(); } catch (Exception ignored) {}
            player = null;
        }
        if (stopPreviewButton != null) stopPreviewButton.setVisibility(View.GONE);
        if (playerBar != null) playerBar.setVisibility(View.GONE);
        if (playButton != null) playButton.setText(R.string.play_audio);
    }

    private void stopAllPlayback() {
        releasePlayer();
        if (streamingActive || streamTrack != null || activeStreamConnection != null) {
            streamSessionId.incrementAndGet();
            streamingActive = false;
            releaseStream();
            if (instantPreviewButton != null) instantPreviewButton.setText(R.string.instant_preview);
            if (generateButton != null) setBusy(false, null);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        appInForeground = true;
    }

    @Override
    protected void onPause() {
        appInForeground = false;
        super.onPause();
    }

    private void notifyGenerationDone(String title, String body) {
        if (appInForeground) return;
        try {
            if (android.os.Build.VERSION.SDK_INT >= 33 && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                return;
            }
            android.app.NotificationManager manager = (android.app.NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (manager == null) return;
            String channelId = "shengyu_generation";
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O && manager.getNotificationChannel(channelId) == null) {
                android.app.NotificationChannel channel = new android.app.NotificationChannel(
                        channelId,
                        "音频生成通知",
                        android.app.NotificationManager.IMPORTANCE_DEFAULT);
                manager.createNotificationChannel(channel);
            }
            android.app.Notification.Builder builder = android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O
                    ? new android.app.Notification.Builder(this, channelId)
                    : new android.app.Notification.Builder(this);
            Intent launchIntent = new Intent(this, MainActivity.class);
            launchIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            int flags = android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.M
                    ? android.app.PendingIntent.FLAG_UPDATE_CURRENT | android.app.PendingIntent.FLAG_IMMUTABLE
                    : android.app.PendingIntent.FLAG_UPDATE_CURRENT;
            android.app.PendingIntent pending = android.app.PendingIntent.getActivity(this, 0, launchIntent, flags);
            builder.setSmallIcon(R.mipmap.ic_launcher)
                    .setContentTitle(title)
                    .setContentText(body)
                    .setAutoCancel(true)
                    .setContentIntent(pending);
            manager.notify((int) (System.currentTimeMillis() & 0x7fffffff), builder.build());
        } catch (Exception ignored) { }
    }

    private static String optNonNull(JSONObject o, String key, String fallback) {
        if (o == null || o.isNull(key)) return fallback;
        String value = o.optString(key, fallback);
        return value == null ? fallback : value;
    }

    private void runIfAlive(Runnable action) {
        runOnUiThread(() -> {
            if (!activityDestroyed && !isFinishing() && !isDestroyed()) {
                action.run();
            }
        });
    }

    private void safeAddGeneration(MobileStore.Generation g) {
        if (activityDestroyed || mobileStore == null) return;
        try { mobileStore.addGeneration(g); } catch (Exception ignored) {}
    }

    private void safeRemoveGeneration(String id) {
        if (activityDestroyed || mobileStore == null) return;
        try { mobileStore.removeGeneration(id); } catch (Exception ignored) {}
    }

    @Override
    protected void onDestroy() {
        activityDestroyed = true;
        streamSessionId.incrementAndGet();
        streamingActive=false;releaseStream();
        stopRecordTimer();
        if(wavRecorder!=null&&wavRecorder.isRecording()){
            final WavRecorder active=wavRecorder;
            new Thread(()->{try{active.stop();}catch(Exception ignored){}},"shengyu-recorder-stop").start();
        }
        if(pendingProjectSave!=null){handler.removeCallbacks(pendingProjectSave);pendingProjectSave.run();}
        releasePlayer();
        executor.shutdownNow();
        super.onDestroy();
    }

    private static final class HttpResult {
        final int code;
        final String body;
        HttpResult(int code, String body) { this.code = code; this.body = body; }
    }

    private static final class SecurePreferences {
        private static final String KEYSTORE = "AndroidKeyStore";
        private static final String ALIAS = "shengyu_mimo_api_key_v1";
        private static final String CIPHER_TEXT = "api_key_cipher";
        private static final String IV = "api_key_iv";
        private final SharedPreferences preferences;

        SecurePreferences(SharedPreferences preferences) { this.preferences = preferences; }

        void setApiKey(String value) throws Exception {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            try {
                cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey(false));
            } catch (Exception broken) {
                cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey(true));
            }
            byte[] encrypted = cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
            preferences.edit()
                .putString(CIPHER_TEXT, Base64.encodeToString(encrypted, Base64.NO_WRAP))
                .putString(IV, Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP))
                .apply();
        }

        String getApiKey() throws Exception {
            String encrypted = preferences.getString(CIPHER_TEXT, "");
            String iv = preferences.getString(IV, "");
            if (encrypted.isEmpty() || iv.isEmpty()) return "";
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(false), new GCMParameterSpec(128, Base64.decode(iv, Base64.DEFAULT)));
            return new String(cipher.doFinal(Base64.decode(encrypted, Base64.DEFAULT)), StandardCharsets.UTF_8);
        }

        void clearApiKey() {
            preferences.edit().remove(CIPHER_TEXT).remove(IV).apply();
        }

        private SecretKey getOrCreateKey(boolean reset) throws Exception {
            KeyStore keyStore = KeyStore.getInstance(KEYSTORE);
            keyStore.load(null);
            if (reset && keyStore.containsAlias(ALIAS)) {
                try { keyStore.deleteEntry(ALIAS); } catch (Exception ignored) {}
            }
            if (!reset && keyStore.containsAlias(ALIAS)) {
                KeyStore.Entry entry = keyStore.getEntry(ALIAS, null);
                if (entry instanceof KeyStore.SecretKeyEntry) {
                    SecretKey existing = ((KeyStore.SecretKeyEntry) entry).getSecretKey();
                    if (existing != null) return existing;
                }
                try { keyStore.deleteEntry(ALIAS); } catch (Exception ignored) {}
            }
            KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE);
            generator.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build());
            return generator.generateKey();
        }
    }
}
