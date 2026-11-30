import { useCallback } from "react";
import { useTranslation } from "react-i18next";

import i18n from "@/i18n";

/**
 * 剪辑台（OpenCut）内置英文文案到简体中文的统一映射表。
 * 切换到中文时返回地道中文；切换到英文或其他语言时原样返回英文。
 */
export const OPENCUT_ZH_MAP: Record<string, string> = {
    // 通用按钮与状态
    Cancel: "取消",
    Save: "保存",
    Saved: "已保存",
    Delete: "删除",
    Clear: "清空",
    "Clear all": "全部清空",
    Import: "导入",
    Export: "导出",
    Copy: "复制",
    Duplicate: "创建副本",
    Split: "分割",
    Reset: "重置",
    "See all": "查看全部",
    "Search...": "搜索…",
    "Searching...": "搜索中…",
    None: "无",
    Normal: "正常",
    Custom: "自定义",
    Unknown: "未知",
    Name: "名称",
    Type: "类型",
    Duration: "时长",
    "File size": "文件大小",
    Size: "尺寸",
    Width: "宽度",
    Height: "高度",
    Color: "颜色",
    Colors: "纯色",
    Content: "内容",
    Note: "备注",
    "Add a note...": "添加备注…",
    "Reset to default color": "恢复默认颜色",
    "Unknown error occurred": "发生未知错误",

    // 素材面板与媒体类型
    Media: "素材",
    Video: "视频",
    Audio: "音频",
    Image: "图片",
    Text: "文字",
    Stickers: "贴纸",
    Effects: "特效",
    Effect: "特效",
    Masks: "蒙版",
    Captions: "字幕",
    Settings: "设置",
    "Sound effects": "音效",
    "Export clips": "导出片段",
    "Add to timeline": "添加到时间轴",
    "Default text": "默认文字",
    "No scenes available": "暂无场景",
    "Delete Scenes": "删除场景",

    // 项目设置与背景
    "Project info": "项目信息",
    Background: "背景",
    "Frame rate": "帧率",
    "Select a frame rate": "选择帧率",
    "Aspect ratio": "画幅比例",
    "Canvas width": "画布宽度",
    "Canvas height": "画布高度",
    "Pick a custom background color": "选择自定义背景颜色",
    "Pattern craft": "纹理图案",
    "Syntax UI": "渐变背景",
    Blur: "模糊",

    // 属性检查器与参数标签
    Transform: "变换",
    Position: "位置",
    "Position X": "位置 X",
    "Position Y": "位置 Y",
    Scale: "缩放",
    "Scale X": "缩放 X",
    "Scale Y": "缩放 Y",
    Rotation: "旋转",
    Rotate: "旋转",
    Opacity: "不透明度",
    "Blend Mode": "混合模式",
    Volume: "音量",
    Muted: "静音",
    Speed: "变速",
    "Change pitch": "随速变调",
    Feather: "羽化",
    Stroke: "描边",
    "Stroke color": "描边颜色",
    "Stroke width": "描边宽度",
    "Stroke align": "描边对齐",
    "Stroke Align": "描边对齐",
    Fill: "填充",
    Inside: "内部",
    Center: "居中",
    Outside: "外部",
    Left: "左对齐",
    Right: "右对齐",
    Font: "字体",
    "Font Family": "字体",
    "Font Size": "字号",
    "Font Weight": "字重",
    "Font Style": "字体样式",
    Bold: "粗体",
    Italic: "斜体",
    Underline: "下划线",
    "Line Through": "删除线",
    "Text Align": "对齐方式",
    "Text Decoration": "文字装饰",
    Spacing: "间距",
    "Letter spacing": "字间距",
    "Letter Spacing": "字间距",
    "Line height": "行高",
    "Line Height": "行高",
    "Corner radius": "圆角半径",
    "Background Enabled": "启用背景",
    "Background Color": "背景颜色",
    "Background Offset X": "背景偏移 X",
    "Background Offset Y": "背景偏移 Y",
    "Background Padding X": "背景水平内边距",
    "Background Padding Y": "背景垂直内边距",
    "Background Radius": "背景圆角",
    Intensity: "强度",
    Depth: "深度",
    Sides: "边数",
    Points: "顶点数",

    // 混合模式
    Darken: "变暗",
    Multiply: "正片叠底",
    "Color Burn": "颜色加深",
    Lighten: "变亮",
    Screen: "滤色",
    "Color Dodge": "颜色减淡",
    "Plus Lighter": "线性减淡",
    Overlay: "叠加",
    "Soft Light": "柔光",
    "Hard Light": "强光",
    Difference: "差值",
    Exclusion: "排除",
    Hue: "色相",
    Saturation: "饱和度",
    Luminosity: "明度",

    // 蒙版与特效
    "Add mask": "添加蒙版",
    "No masks": "暂无蒙版",
    "Add a mask to hide or reveal parts of this layer.": "添加蒙版以隐藏或显示图层的局部区域。",
    "No effects": "暂无特效",
    "Add effects to this layer from the Assets panel.": "从左侧素材面板为当前图层添加特效。",
    Rectangle: "矩形",
    Ellipse: "椭圆",
    Diamond: "菱形",
    Star: "星形",
    Heart: "心形",
    Polygon: "多边形",
    "Pen tool": "钢笔工具",
    Spotlight: "聚光灯",
    "Cinematic Bars": "电影黑边",

    // 音效、贴纸、字幕
    "Search sound effects": "搜索音效",
    "No saved sounds": "暂无收藏音效",
    "Clear all saved sounds?": "确定清空全部已收藏音效？",
    "Clear all sounds": "清空全部音效",
    "Click the heart icon on any sound to save it here": "点击任意音效上的爱心图标即可收藏到这里",
    "Loading more sounds...": "正在加载更多音效…",
    "Loading saved sounds...": "正在加载已收藏音效…",
    "Loading sounds...": "正在加载音效…",
    "Show only commercially licensed": "仅显示可商用授权",
    "Sticker categories": "贴纸分类",
    "No stickers found": "未找到相关贴纸",
    "Failed to add sticker to timeline": "添加贴纸到时间轴失败",
    Language: "语言",
    "Select a language": "选择语言",
    "Auto detect": "自动检测",

    // 预览区与辅助线
    Guides: "辅助线",
    Grid: "网格",
    "Copy snapshot": "复制当前帧",
    "Full screen": "全屏预览",
    "Failed to copy snapshot": "复制画面快照失败",
    "Failed to save snapshot": "保存画面快照失败",

    // 时间轴、书签与曲线编辑器
    Timeline: "时间轴",
    "Timeline ruler": "时间标尺",
    "Delete track": "删除轨道",
    "Paste elements": "粘贴片段",
    "Replace media": "替换素材",
    "Reveal media": "在素材库中定位",
    "Select keyframe": "选择关键帧",
    "delete bookmark": "删除书签",
    Presets: "预设",
    "Curve preset preview": "曲线预设预览",
    "{{count}} elements selected": "已选中 {{count}} 个片段",
    "Toggle {{label}} keyframe": "切换「{{label}}」关键帧",
    "Only showing sounds licensed for commercial use": "仅展示允许商用的音效",
    "Showing all sounds regardless of license": "展示全部音效（不限授权）",
    "No sounds found": "未找到相关音效",
    "No sounds available": "在线音效库暂不可用，可直接通过顶部「导入素材」导入画布音频或本地音频",
    "No active project": "暂无打开的项目",
    "Export failed": "导出失败",
    "Retry": "重试",
    "Copy error": "复制错误信息",
    "Copied": "已复制",
};

export function translateOpencutText(text: string, lang = i18n.language): string {
    if (!text) return text;
    if (!lang || !lang.toLowerCase().startsWith("zh")) return text;
    return OPENCUT_ZH_MAP[text] ?? text;
}

export function useOpencutT() {
    const { i18n: instance } = useTranslation();
    const lang = instance.language;
    return useCallback(
        (text: string, vars?: Record<string, string | number>) => {
            let result = translateOpencutText(text, lang);
            if (vars) {
                for (const [key, value] of Object.entries(vars)) {
                    result = result.replaceAll(`{{${key}}}`, String(value));
                }
            }
            return result;
        },
        [lang],
    );
}
