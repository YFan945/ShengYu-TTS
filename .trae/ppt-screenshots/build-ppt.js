const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname);
const data = JSON.parse(fs.readFileSync(path.join(dir, 'screenshots.json'), 'utf8'));

const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>声屿 · MiMo 语音创作台</title>
<style>
*, *::before, *::after { margin: 0; padding: 0; box-sizing: border-box; }
html, body { width: 100%; height: 100%; overflow: hidden; background: #e8e8ec; font-family: "Noto Sans SC Variable", "Microsoft YaHei UI", "PingFang SC", sans-serif; color: #20242f; }

#canvas {
  position: fixed;
  top: 50%; left: 50%;
  width: 1280px; height: 720px;
  transform: translate(-50%, -50%) scale(1);
  background: #f6f7fb;
  box-shadow: 0 10px 60px rgba(57,65,96,.12), 0 2px 8px rgba(57,65,96,.06);
  overflow: hidden;
}

.slide {
  position: absolute;
  inset: 0;
  width: 1280px; height: 720px;
  opacity: 0; visibility: hidden;
  transition: opacity .5s cubic-bezier(.2,.7,.2,1), visibility .5s;
  display: grid;
  padding: 56px 72px;
}
.slide.active { opacity: 1; visibility: visible; }

/* Typography */
.h-display { font-size: 72px; font-weight: 820; line-height: 1.08; letter-spacing: -.045em; color: #20242f; }
.h-1 { font-size: 44px; font-weight: 820; line-height: 1.1; letter-spacing: -.04em; color: #20242f; }
.h-2 { font-size: 32px; font-weight: 780; line-height: 1.15; letter-spacing: -.025em; color: #20242f; }
.h-3 { font-size: 22px; font-weight: 760; line-height: 1.25; color: #20242f; }
.lead { font-size: 16px; font-weight: 400; line-height: 1.6; color: #707788; max-width: 62ch; }
.body { font-size: 15px; font-weight: 400; line-height: 1.55; color: #20242f; }
.kicker { font-size: 11px; font-weight: 760; letter-spacing: .08em; text-transform: uppercase; color: #6c5ce7; }
.mono { font-size: 13px; font-weight: 500; font-family: "Manrope Variable", monospace; color: #969dab; }

/* Chrome */
.chrome-top {
  position: absolute; top: 28px; left: 77px; right: 77px;
  display: flex; justify-content: space-between; align-items: center;
  font-size: 12px; color: #969dab; z-index: 10;
}
.chrome-bottom {
  position: absolute; bottom: 28px; left: 77px; right: 77px;
  display: flex; justify-content: space-between; align-items: center;
  font-size: 12px; color: #969dab; z-index: 10;
}
.deck:has(.s-close.active) .chrome-top,
.deck:has(.s-close.active) .chrome-bottom { opacity: 0; visibility: hidden; }

/* Nav Dots */
.nav-dots {
  position: absolute; bottom: 28px; left: 50%; transform: translateX(-50%);
  display: flex; gap: 8px; z-index: 20;
}
.nav-dots button {
  width: 8px; height: 8px; border-radius: 9999px; border: none;
  background: #cfd5e1; cursor: pointer; padding: 0;
  transition: background .3s, transform .3s;
}
.nav-dots button.active { background: #6c5ce7; transform: scale(1.3); }
.nav-dots button:hover { background: #969dab; }

/* Stagger */
.stagger > * {
  opacity: 0; transform: translateY(16px);
  transition: opacity .45s cubic-bezier(.2,.7,.2,1), transform .45s cubic-bezier(.2,.7,.2,1);
}
.slide.active .stagger > *:nth-child(1) { opacity: 1; transform: none; transition-delay: .1s; }
.slide.active .stagger > *:nth-child(2) { opacity: 1; transform: none; transition-delay: .2s; }
.slide.active .stagger > *:nth-child(3) { opacity: 1; transform: none; transition-delay: .3s; }
.slide.active .stagger > *:nth-child(4) { opacity: 1; transform: none; transition-delay: .4s; }
.slide.active .stagger > *:nth-child(5) { opacity: 1; transform: none; transition-delay: .5s; }
.slide.active .stagger > *:nth-child(6) { opacity: 1; transform: none; transition-delay: .6s; }

/* Cards */
.card {
  background: #ffffff;
  border: 1px solid #e1e5ee;
  border-radius: 16px;
  box-shadow: 0 18px 48px rgba(57,65,96,.08);
}

/* T01-D Cover Hero */
.s-cover-hero {
  grid-template-rows: 1fr auto;
  padding: 0; overflow: hidden;
  background: radial-gradient(circle at 88% 8%, rgba(131,183,245,.22), transparent 30%),
              radial-gradient(circle at 28% 96%, rgba(139,112,238,.12), transparent 32%),
              #f6f7fb;
}
.cover-hero-content {
  position: relative; z-index: 2; padding: 0 52px 28px; align-self: end; max-width: 70%;
}
.cover-hero-content .h-display { font-size: 96px; line-height: .94; font-weight: 820; margin-top: 16px; color: #20242f; }
.cover-hero-content .lead { margin-top: 20px; max-width: 48ch; font-size: 16px; color: #707788; }
.cover-hero-meta {
  position: relative; z-index: 2; padding: 18px 52px;
  display: flex; justify-content: flex-end; gap: 32px; font-size: 12px; color: #969dab;
}
.cover-hero-img {
  position: absolute; right: 0; top: 0; width: 55%; height: 100%;
  object-fit: cover; border-radius: 0 0 0 40px;
  clip-path: polygon(15% 0, 100% 0, 100% 100%, 0 100%);
}

/* T06 Refine List */
.s-refine { grid-template-columns: 34% 1fr; gap: 72px; align-items: center; }
.refine-list { align-content: center; max-height: 582px; overflow: hidden; }
.refine-item { display: grid; grid-template-columns: 90px 1fr; gap: 32px; padding: 18px 0; align-items: start; }
.refine-item .idx { font-size: 13px; padding-top: 5px; color: #969dab; }
.refine-item .idx b { color: #6c5ce7; font-weight: 780; }
.refine-item .h { font-size: 22px; font-weight: 760; color: #20242f; }
.refine-item .d { font-size: 13.5px; line-height: 1.55; margin-top: 6px; max-width: 68ch; color: #707788; }

/* T04 Grid Lines */
.s-lines { display: flex !important; flex-direction: column; justify-content: center; gap: 32px; }
.lines-head { display: grid; grid-template-columns: 1fr auto; align-items: end; gap: 32px; }
.lines-head .h-1 { font-size: 40px; }
.lines-head .lead { font-size: 14px; }
.lines-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; overflow: hidden; flex-shrink: 0; }
.line-cell { padding: 24px 20px 20px; display: flex; flex-direction: column; gap: 8px; background: #ffffff; border: 1px solid #e1e5ee; border-radius: 16px; box-shadow: 0 10px 34px rgba(57,65,96,.045); position: relative; }
.line-cell .num { font-size: 28px; font-weight: 200; color: #e1e5ee; position: absolute; top: 18px; right: 18px; }
.line-cell .name { font-size: 18px; font-weight: 760; color: #20242f; }
.line-cell .en { font-size: 10px; color: #969dab; }
.line-cell .desc { font-size: 12px; margin-top: 12px; line-height: 1.5; color: #707788; }
.line-cell .accent { font-size: 10px; color: #6c5ce7; margin-top: auto; font-weight: 720; }

/* T05 Team Cards */
.s-team { grid-template-columns: 40% 1fr; gap: 77px; align-items: center; }
.team-cards { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; max-height: 582px; overflow: hidden; align-content: center; }
.team-card { padding: 24px; min-height: 168px; display: flex; flex-direction: column; gap: 12px; background: #ffffff; border-radius: 16px; border: 1px solid #e1e5ee; box-shadow: 0 10px 34px rgba(57,65,96,.045); }
.team-card .idx { font-size: 12px; color: #969dab; }
.team-card .title { font-size: 19px; font-weight: 760; color: #20242f; }
.team-card .en-sub { font-size: 11px; color: #969dab; margin-top: 4px; }
.team-card .desc { font-size: 13px; line-height: 1.55; margin-top: auto; color: #707788; }

/* T10 Feature Split */
.s-feature { grid-template-columns: 55% 1fr; gap: 64px; align-items: center; }
.feature-img { border-radius: 16px; overflow: hidden; max-height: 608px; border: 1px solid #e1e5ee; box-shadow: 0 18px 48px rgba(57,65,96,.08); }
.feature-img img { width: 100%; height: 100%; max-height: 608px; object-fit: cover; }
.feature-text .h-1 { font-size: 42px; line-height: 1.1; }
.feature-text .lead { margin-top: 18px; }
.feature-text { max-height: 582px; overflow: hidden; align-self: center; }
.feature-points { margin-top: 28px; }
.feature-point { display: grid; grid-template-columns: 60px 1fr; gap: 20px; padding: 14px 0; }
.feature-point .idx { font-size: 13px; padding-top: 4px; color: #6c5ce7; font-weight: 720; }
.feature-point .h { font-size: 18px; font-weight: 760; color: #20242f; }
.feature-point .d { font-size: 13.5px; margin-top: 5px; line-height: 1.55; color: #707788; }

/* T09 Gallery */
.s-gallery { padding-top: 80px; padding-bottom: 84px; gap: 16px; grid-template-rows: auto 1fr; }
.gallery-head { display: grid; grid-template-columns: auto 1fr; align-items: end; gap: 32px; }
.gallery-head .h-1 { font-size: 40px; margin-top: 12px; }
.gallery-head .lead { font-size: 14px; }
.gallery-grid { display: grid; grid-template-columns: 1fr 1fr; grid-template-rows: 1fr 1fr; gap: 12px; min-height: 0; overflow: hidden; }
.gallery-card { display: flex; flex-direction: column; gap: 10px; min-height: 0; overflow: hidden; }
.gallery-img { flex: 1; min-height: 0; overflow: hidden; border-radius: 16px; border: 1px solid #e1e5ee; box-shadow: 0 10px 34px rgba(57,65,96,.045); }
.gallery-img img { width: 100%; height: 100%; object-fit: cover; }
.gallery-cap { display: flex; align-items: center; gap: 14px; }
.gallery-cap .label { font-size: 11px; color: #6c5ce7; font-weight: 760; }
.gallery-cap .title { font-size: 15px; font-weight: 600; color: #20242f; }

/* T12 Trio */
.s-trio { padding-top: 80px; padding-bottom: 84px; gap: 16px; grid-template-rows: auto 1fr; }
.trio-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; min-height: 0; overflow: hidden; }
.trio-side { display: grid; grid-template-rows: 1fr 1fr; gap: 16px; min-height: 0; }
.trio-main, .trio-card { min-height: 0; overflow: hidden; }
.trio-img { flex: 1; min-height: 0; overflow: hidden; border-radius: 16px; border: 1px solid #e1e5ee; box-shadow: 0 10px 34px rgba(57,65,96,.045); }
.trio-img img { width: 100%; height: 100%; object-fit: cover; }
.trio-cap { display: flex; align-items: center; gap: 12px; margin-top: 10px; }
.trio-cap .label { font-size: 11px; color: #6c5ce7; font-weight: 760; }
.trio-cap .title { font-size: 14px; font-weight: 600; color: #20242f; }

/* T08 Closing */
.s-close { grid-template-columns: 1fr 1fr; padding: 0; }
.close-left { padding: 28px 46px 28px 77px; background: radial-gradient(circle at 88% 8%, rgba(131,183,245,.22), transparent 30%), radial-gradient(circle at 28% 96%, rgba(139,112,238,.12), transparent 32%), #f6f7fb; display: flex; flex-direction: column; justify-content: space-between; position: relative; overflow: hidden; }
.close-left > * { position: relative; z-index: 1; }
.chrome-min { font-size: 12px; color: #969dab; display: flex; justify-content: space-between; }
.manifesto h2 { font-size: 80px; font-weight: 820; line-height: .96; color: #20242f; margin-top: 12px; letter-spacing: -.045em; }
.manifesto .meta { font-size: 12px; color: #6c5ce7; letter-spacing: .08em; font-weight: 760; }
.manifesto .sub { font-size: 15px; margin-top: 10px; color: #707788; }
.sig { font-size: 12px; color: #969dab; display: flex; justify-content: space-between; }
.close-right { padding: 28px 77px 28px 46px; background: #ffffff; display: flex; flex-direction: column; justify-content: space-between; border-left: 1px solid #e1e5ee; }
.takeaways { display: flex; flex-direction: column; gap: 0; }
.take-item { display: grid; grid-template-columns: auto 1fr; gap: 24px; padding: 20px 0; }
.take-item .num { font-size: 52px; font-weight: 200; color: #e1e5ee; }
.take-item h3 { font-size: 22px; margin-bottom: 8px; color: #20242f; font-weight: 760; }
.take-item p { font-size: 15px; color: #707788; line-height: 1.5; }
.foot { font-size: 12px; color: #6c5ce7; font-weight: 720; }

.accent { color: #6c5ce7; }
.muted { color: #969dab; }
</style>
</head>
<body>
<div class="deck" id="canvas">

  <div class="chrome-top">
    <span>声屿 · MiMo 语音创作台</span>
    <span>2026</span>
  </div>
  <div class="chrome-bottom">
    <span>ShengYu Voice Studio</span>
    <span><span id="pageNum">01</span> / 09</span>
  </div>
  <div class="nav-dots" id="navDots"></div>

  <!-- SLIDE 01: COVER -->
  <section class="slide s-cover-hero active" data-page="01">
    <img class="cover-hero-img" src="${data['01-synthesis']}" alt="声屿语音创作台界面">
    <div class="cover-hero-content stagger">
      <span class="kicker">MiMo-V2.5-TTS</span>
      <h1 class="h-display">声屿<br>语音创作台</h1>
      <p class="lead">基于小米 MiMo-V2.5-TTS 的专业声音创作平台，覆盖预置音色合成、文本音色设计与授权样本音色克隆。</p>
    </div>
    <div class="cover-hero-meta">
      <span>Web · Desktop · Android</span>
      <span>v0.1.6</span>
    </div>
  </section>

  <!-- SLIDE 02: PAIN POINTS -->
  <section class="slide s-refine" data-page="02">
    <div class="stagger">
      <span class="kicker">01 / 挑战</span>
      <h1 class="h-1">专业 TTS 的<br>使用门槛</h1>
      <p class="lead">当前语音合成工具普遍存在体验割裂、操作复杂的问题，创作者难以快速将想法转化为高质量声音。</p>
    </div>
    <div class="refine-list stagger">
      <div class="refine-item">
        <span class="idx"><b>01</b> · 痛点</span>
        <div><div class="h">API 调用复杂</div><div class="d">开发者需要处理鉴权、流式协议、格式转换等底层细节，非技术用户无法直接使用。</div></div>
      </div>
      <div class="refine-item">
        <span class="idx"><b>02</b> · 痛点</span>
        <div><div class="h">音色选择有限</div><div class="d">大多数平台仅提供少量预置音色，无法满足个性化声音设计需求。</div></div>
      </div>
      <div class="refine-item">
        <span class="idx"><b>03</b> · 痛点</span>
        <div><div class="h">跨平台体验割裂</div><div class="d">Web、桌面、移动端各自为政，项目数据和生成历史无法同步。</div></div>
      </div>
      <div class="refine-item">
        <span class="idx"><b>04</b> · 痛点</span>
        <div><div class="h">隐私与安全顾虑</div><div class="d">API Key 明文存储、云端处理敏感音频数据，用户对隐私保护缺乏信心。</div></div>
      </div>
    </div>
  </section>

  <!-- SLIDE 03: SOLUTION -->
  <section class="slide s-lines" data-page="03">
    <div class="lines-head stagger">
      <div>
        <span class="kicker">02 / 方案</span>
        <h1 class="h-1">三合一创作工作流</h1>
      </div>
      <p class="lead">一个平台，三种创作方式，覆盖从快速合成到深度设计的全场景需求。</p>
    </div>
    <div class="lines-grid stagger">
      <div class="line-cell">
        <span class="num">01</span>
        <div class="name">合成音频</div>
        <div class="en">Synthesis</div>
        <div class="desc">选择 9 个官方预置或 12 个内置设计音色，输入文本与导演指令，一键生成高质量音频。支持 PCM16 低延迟流式试听。</div>
        <div class="accent">即时反馈 →</div>
      </div>
      <div class="line-cell">
        <span class="num">02</span>
        <div class="name">设计音色</div>
        <div class="en">Voice Design</div>
        <div class="desc">用自然语言描述年龄、性别、质感、情绪、节奏与角色，组合器自动生成精确的音色描述配方并保存到音色库。</div>
        <div class="accent">创意表达 →</div>
      </div>
      <div class="line-cell">
        <span class="num">03</span>
        <div class="name">克隆音色</div>
        <div class="en">Voice Clone</div>
        <div class="desc">上传或录制 MP3/WAV 授权样本，平台自动裁剪静音并生成克隆音色。支持文件签名校验与 10MB Base64 上限。</div>
        <div class="accent">真实还原 →</div>
      </div>
    </div>
  </section>

  <!-- SLIDE 04: CORE FEATURES -->
  <section class="slide s-team" data-page="04">
    <div class="stagger">
      <span class="kicker">03 / 核心能力</span>
      <h1 class="h-1">四大核心<br>创作能力</h1>
      <p class="lead">从声音选择到生成管理，每个环节都经过精心设计。</p>
    </div>
    <div class="team-cards stagger">
      <div class="team-card">
        <span class="idx">— 01</span>
        <div class="title">智能音色库</div>
        <div class="en-sub">Voice Library</div>
        <div class="desc">21 款精选音色，支持搜索、筛选、收藏和固定文案试听。一键送往合成台，自动恢复选择。</div>
      </div>
      <div class="team-card">
        <span class="idx">— 02</span>
        <div class="title">导演指令系统</div>
        <div class="en-sub">Director Control</div>
        <div class="desc">自然语言描述语速、情绪与场景，配合 16 种内联情绪/呼吸标签，精确控制每一处表达细节。</div>
      </div>
      <div class="team-card">
        <span class="idx">— 03</span>
        <div class="title">版本管理与对比</div>
        <div class="en-sub">Version Control</div>
        <div class="desc">生成历史自动保存，支持 A/B 对比试听。七天回收站机制，误删可恢复，批量操作高效管理。</div>
      </div>
      <div class="team-card">
        <span class="idx">— 04</span>
        <div class="title">本地工作区</div>
        <div class="en-sub">Local Workspace</div>
        <div class="desc">SQLite 本地存储项目草稿、音色库与生成历史。支持 ZIP 备份、合并恢复与安全清理。</div>
      </div>
    </div>
  </section>

  <!-- SLIDE 05: TECH HIGHLIGHTS -->
  <section class="slide s-feature" data-page="05">
    <div class="feature-img stagger">
      <img src="${data['01-synthesis']}" alt="声屿合成音频界面 - 声轨纸带与低延迟试听">
    </div>
    <div class="feature-text stagger">
      <span class="kicker">04 / 技术亮点</span>
      <h1 class="h-1">低延迟流式<br>音频体验</h1>
      <p class="lead">官方预置与克隆音色使用 PCM16 低延迟流式试听，设计音色自动降级为完整 WAV 试听。</p>
      <div class="feature-points">
        <div class="feature-point">
          <span class="idx">01</span>
          <div><div class="h">流式 PCM16 播放</div><div class="d">浏览器原生 AudioContext 逐块解码播放，无需等待完整文件下载。</div></div>
        </div>
        <div class="feature-point">
          <span class="idx">02</span>
          <div><div class="h">智能降级策略</div><div class="d">VoiceDesign 流式接口为兼容模式，平台自动切换为完整生成后播放。</div></div>
        </div>
        <div class="feature-point">
          <span class="idx">03</span>
          <div><div class="h">试听缓存机制</div><div class="d">首次试听缓存到本机，后续播放不重复消耗 API 配额。</div></div>
        </div>
      </div>
    </div>
  </section>

  <!-- SLIDE 06: INTERFACE GALLERY -->
  <section class="slide s-gallery" data-page="06">
    <div class="gallery-head stagger">
      <div>
        <span class="kicker">05 / 界面设计</span>
        <h1 class="h-1">清冷声学工作室美学</h1>
      </div>
      <p class="lead">鸢尾紫主操作色，天蓝、薄荷绿与琥珀橙辅助区分创作流程与数据类型。</p>
    </div>
    <div class="gallery-grid stagger">
      <div class="gallery-card">
        <div class="gallery-img"><img src="${data['01-synthesis']}" alt="合成音频界面"></div>
        <div class="gallery-cap"><span class="label">合成台</span><span class="title">音色选择与音频合成</span></div>
      </div>
      <div class="gallery-card">
        <div class="gallery-img"><img src="${data['02-design']}" alt="设计音色界面"></div>
        <div class="gallery-cap"><span class="label">设计台</span><span class="title">自然语言音色描述</span></div>
      </div>
      <div class="gallery-card">
        <div class="gallery-img"><img src="${data['03-clone']}" alt="克隆音色界面"></div>
        <div class="gallery-cap"><span class="label">克隆台</span><span class="title">授权样本音色克隆</span></div>
      </div>
      <div class="gallery-card">
        <div class="gallery-img"><img src="${data['04-library']}" alt="音色库界面"></div>
        <div class="gallery-cap"><span class="label">音色库</span><span class="title">集中管理所有可用音色</span></div>
      </div>
    </div>
  </section>

  <!-- SLIDE 07: MULTI-PLATFORM -->
  <section class="slide s-trio" data-page="07">
    <div class="gallery-head stagger">
      <div>
        <span class="kicker">06 / 多平台</span>
        <h1 class="h-1">全平台覆盖</h1>
      </div>
      <p class="lead">Web、Windows 桌面、Android 移动端，同一套创作体验随处可用。</p>
    </div>
    <div class="trio-grid stagger">
      <div class="trio-main">
        <div class="trio-img"><img src="${data['06-workspace']}" alt="本地工作区界面"></div>
        <div class="trio-cap"><span class="label">全平台</span><span class="title">Web · Desktop · Mobile</span></div>
      </div>
      <div class="trio-side">
        <div class="trio-card">
          <div class="trio-img"><img src="${data['05-history']}" alt="生成历史界面"></div>
          <div class="trio-cap"><span class="label">历史页</span><span class="title">版本管理与回收站</span></div>
        </div>
        <div class="trio-card">
          <div class="trio-img"><img src="${data['04-library']}" alt="音色库界面"></div>
          <div class="trio-cap"><span class="label">音色库</span><span class="title">21 款精选音色</span></div>
        </div>
      </div>
    </div>
  </section>

  <!-- SLIDE 08: PRIVACY -->
  <section class="slide s-refine" data-page="08">
    <div class="stagger">
      <span class="kicker">07 / 隐私</span>
      <h1 class="h-1">数据安全<br>与隐私保护</h1>
      <p class="lead">从 API Key 到生成音频，每个环节都遵循最小权限与本地优先原则。</p>
    </div>
    <div class="refine-list stagger">
      <div class="refine-item">
        <span class="idx"><b>01</b> · 安全</span>
        <div><div class="h">API Key 服务端隔离</div><div class="d">桌面版 Key 仅在 Next.js 服务端读取，Android 版使用 Keystore 加密存储，界面不回显。</div></div>
      </div>
      <div class="refine-item">
        <span class="idx"><b>02</b> · 隐私</span>
        <div><div class="h">本地数据存储</div><div class="d">音频、样本、数据库均保存在本地 data 目录，Git 默认忽略，不上传云端。</div></div>
      </div>
      <div class="refine-item">
        <span class="idx"><b>03</b> · 授权</span>
        <div><div class="h">克隆授权确认</div><div class="d">创建克隆音色前必须确认已获得声音本人授权，删除音色时同步删除本地样本。</div></div>
      </div>
      <div class="refine-item">
        <span class="idx"><b>04</b> · 备份</span>
        <div><div class="h">ZIP 备份与恢复</div><div class="d">本地工作区可导出 ZIP 备份，导入时合并恢复，冲突项目获得新 ID 不覆盖。</div></div>
      </div>
    </div>
  </section>

  <!-- SLIDE 09: CLOSING -->
  <section class="slide s-close" data-page="09">
    <div class="close-left">
      <div class="chrome-min"><span>09</span><span>Closing</span></div>
      <div class="manifesto stagger">
        <div class="meta">声屿 · ShengYu</div>
        <h2>让每个想法<br>都有声音</h2>
        <div class="sub">MiMo-V2.5-TTS 声音创作平台</div>
      </div>
      <div class="sig"><span>ShengYu Voice Studio</span><span>2026</span></div>
    </div>
    <div class="close-right">
      <div class="chrome-min"><span>Takeaways</span><span>03 Points</span></div>
      <div class="takeaways stagger">
        <div class="take-item">
          <div class="num">01</div>
          <div><h3>三合一工作流</h3><p>合成、设计、克隆三种创作方式覆盖全场景需求，一个平台完成所有声音创作。</p></div>
        </div>
        <div class="take-item">
          <div class="num">02</div>
          <div><h3>专业级体验</h3><p>PCM16 流式试听、导演指令系统、A/B 对比管理，为创作者提供精确的声音控制能力。</p></div>
        </div>
        <div class="take-item">
          <div class="num">03</div>
          <div><h3>全平台覆盖</h3><p>Web、Windows 桌面、Android 移动端统一体验，本地优先的数据策略保障隐私安全。</p></div>
        </div>
      </div>
      <div class="foot">→ 开始你的声音创作之旅</div>
    </div>
  </section>

</div>

<script>
(function() {
  const slides = document.querySelectorAll('.slide');
  const total = slides.length;
  let current = 0;
  const navDots = document.getElementById('navDots');
  for (let i = 0; i < total; i++) {
    const btn = document.createElement('button');
    btn.className = i === 0 ? 'active' : '';
    btn.setAttribute('aria-label', '第' + (i + 1) + '页');
    btn.addEventListener('click', () => goTo(i));
    navDots.appendChild(btn);
  }
  function goTo(index) {
    if (index < 0 || index >= total) return;
    slides[current].classList.remove('active');
    navDots.children[current].classList.remove('active');
    current = index;
    slides[current].classList.add('active');
    navDots.children[current].classList.add('active');
    document.getElementById('pageNum').textContent = String(current + 1).padStart(2, '0');
  }
  function next() { goTo(current + 1 < total ? current + 1 : 0); }
  function prev() { goTo(current - 1 >= 0 ? current - 1 : total - 1); }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === ' ') { e.preventDefault(); next(); }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); prev(); }
    if (e.key === 'Home') { e.preventDefault(); goTo(0); }
    if (e.key === 'End') { e.preventDefault(); goTo(total - 1); }
    if (e.key === 'f' || e.key === 'F11') { e.preventDefault(); toggleFullscreen(); }
  });
  let wheelLock = false;
  document.addEventListener('wheel', (e) => {
    if (wheelLock) return;
    wheelLock = true;
    if (e.deltaY > 0) next(); else prev();
    setTimeout(() => { wheelLock = false; }, 600);
  }, { passive: true });
  let touchStartX = 0, touchStartY = 0;
  document.addEventListener('touchstart', (e) => { touchStartX = e.touches[0].clientX; touchStartY = e.touches[0].clientY; }, { passive: true });
  document.addEventListener('touchend', (e) => {
    const dx = e.changedTouches[0].clientX - touchStartX;
    const dy = e.changedTouches[0].clientY - touchStartY;
    if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 50) { if (dx < 0) next(); else prev(); }
  }, { passive: true });
  function toggleFullscreen() {
    if (!document.fullscreenElement) { document.documentElement.requestFullscreen().catch(() => {}); }
    else { document.exitFullscreen(); }
  }
  function resize() {
    const canvas = document.getElementById('canvas');
    const sw = window.innerWidth / 1280;
    const sh = window.innerHeight / 720;
    const s = Math.min(sw, sh);
    canvas.style.transform = 'translate(-50%,-50%) scale(' + s + ')';
  }
  window.addEventListener('resize', resize);
  resize();
})();
</script>
</body>
</html>`;

fs.writeFileSync(path.join(dir, '..', '..', 'shengyu-ppt.html'), html);
console.log('PPT generated: shengyu-ppt.html');
console.log('File size:', (fs.statSync(path.join(dir, '..', '..', 'shengyu-ppt.html')).size / 1024 / 1024).toFixed(2), 'MB');
