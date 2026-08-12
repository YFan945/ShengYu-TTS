package com.shengyu.voicestudio;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

final class VoiceCatalog {
    static final String CN_PREVIEW="你好，这里是声屿。愿这段声音，为你的故事带来恰到好处的温度。";
    static final String EN_PREVIEW="Hello, this is Shengyu. Let this voice bring the right tone to your story.";

    static final class VoiceOption {
        String id,kind,origin,name,description,providerVoiceId,language,gender,tags,value,sampleUri,previewUri,previewText;
        boolean favorite,authorized,protectedVoice,streaming,singing;
        String typeLabel(){return "official".equals(origin)?"官方预置":"builtin".equals(origin)?"内置设计":"clone".equals(kind)?"授权克隆":"我的设计";}
        String label(){return name+" · "+typeLabel();}
    }

    static List<VoiceOption> all(MobileStore store, android.content.SharedPreferences preferences) {
        List<VoiceOption> out=new ArrayList<>(system(preferences));
        for(MobileStore.Voice v:store.listVoices()){
            VoiceOption o=new VoiceOption();o.id=v.id;o.kind=v.kind;o.origin=v.origin;o.name=v.name;o.description=v.description;o.language=v.language;o.gender=v.gender;o.tags=v.tags;o.value=v.value;o.sampleUri=v.sampleUri;o.previewUri=v.previewUri;o.previewText=v.previewText.isEmpty()?CN_PREVIEW:v.previewText;o.favorite=v.favorite||preferences.getBoolean("favorite_"+v.id,false);o.authorized=v.authorized;o.protectedVoice=v.protectedVoice;o.streaming="clone".equals(v.kind);o.singing=false;out.add(o);
        }
        return out;
    }

    static List<VoiceOption> system(android.content.SharedPreferences preferences){
        List<VoiceOption> out=new ArrayList<>();
        Object[][] presets={
            {"mimo_default","智能默认","自然通用，适合快速试听","zh","neutral",new String[]{"通用","自然"},true},
            {"冰糖","冰糖","清甜通透的中文女声","zh","female",new String[]{"清甜","广告"},true},
            {"茉莉","茉莉","温柔亲切的中文女声","zh","female",new String[]{"温柔","叙事"},true},
            {"苏打","苏打","明朗有活力的中文男声","zh","male",new String[]{"活力","短视频"},true},
            {"白桦","白桦","沉稳可靠的中文男声","zh","male",new String[]{"沉稳","纪实"},true},
            {"Mia","Mia","Bright and friendly English female voice","en","female",new String[]{"bright","story"},false},
            {"Chloe","Chloe","Warm and composed English female voice","en","female",new String[]{"warm","narration"},false},
            {"Milo","Milo","Youthful and lively English male voice","en","male",new String[]{"youthful","social"},false},
            {"Dean","Dean","Confident and grounded English male voice","en","male",new String[]{"confident","documentary"},false}
        };
        for(Object[] p:presets){VoiceOption o=new VoiceOption();o.id="system-preset-"+p[0];o.kind="preset";o.origin="official";o.providerVoiceId=(String)p[0];o.name=(String)p[1];o.description=(String)p[2];o.language=(String)p[3];o.gender=(String)p[4];o.tags=String.join(",",(String[])p[5]);o.streaming=true;o.singing=true;o.protectedVoice=true;o.previewText="en".equals(o.language)?EN_PREVIEW:CN_PREVIEW;o.previewUri=preferences.getString("preview_"+o.id,"");o.favorite=preferences.getBoolean("favorite_"+o.id,false);out.add(o);}
        Object[][] designs={
            {"朝露少女","十八岁左右的女声，清澈轻盈，微带笑意，语速明快","female","清澈,青春"},
            {"夜航电台","三十岁左右的中性声音，低缓、松弛，像深夜电台主播","neutral","低缓,电台"},
            {"清朗学长","二十多岁的男声，干净清朗，表达耐心且有亲和力","male","清朗,教程"},
            {"沉稳纪实","四十岁左右的男声，声线厚实，克制、可信，节奏稳定","male","沉稳,纪录片"},
            {"元气伙伴","年轻中性声音，充满活力和感染力，节奏轻快","neutral","元气,活动"},
            {"温柔母亲","四十岁左右的女声，柔和包容，有安定人心的力量","female","柔和,陪伴"},
            {"古风书生","青年男声，清雅温润，吐字稳重，带古典叙事感","male","古风,有声书"},
            {"冷静研究员","成年中性声音，理性克制，发音精准，信息密度高","neutral","理性,科普"},
            {"童话精灵","轻盈空灵的年轻女声，好奇、灵动，富有想象力","female","童话,灵动"},
            {"硬朗探员","三十多岁的男声，略带沙哑，简洁果断，节奏紧凑","male","硬朗,剧情"},
            {"都市知性","三十岁左右的女声，知性从容，咬字清晰，现代感强","female","知性,品牌"},
            {"轻喜剧搭档","年轻中性声音，语气俏皮，停顿灵活，擅长轻松叙事","neutral","俏皮,轻喜剧"}
        };
        for(int i=0;i<designs.length;i++){Object[] p=designs[i];VoiceOption o=new VoiceOption();o.id="system-design-"+(i+1);o.kind="design";o.origin="builtin";o.name=(String)p[0];o.description=(String)p[1];o.value=o.description;o.language="zh";o.gender=(String)p[2];o.tags=(String)p[3];o.streaming=false;o.singing=false;o.protectedVoice=true;o.previewText=CN_PREVIEW;o.previewUri=preferences.getString("preview_"+o.id,"");o.favorite=preferences.getBoolean("favorite_"+o.id,false);out.add(o);}
        return out;
    }

    static String[] labels(List<VoiceOption> voices){String[] labels=new String[voices.size()];for(int i=0;i<voices.size();i++)labels[i]=voices.get(i).label();return labels;}
    static List<String> tags(VoiceOption voice){return voice.tags.isEmpty()?new ArrayList<>():Arrays.asList(voice.tags.split(","));}
}
