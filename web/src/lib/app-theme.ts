import type { ThemeConfig } from "antd";
import { theme as antdTheme } from "antd";

const neutral = {
    light: {
        primary: "#171717",
        primaryHover: "#000000",
        primaryText: "#ffffff",
        elevatedBg: "#ffffff",
        itemHoverBg: "rgba(23, 23, 23, 0.06)",
        itemSelectedBg: "rgba(23, 23, 23, 0.1)",
        itemSelectedHoverBg: "rgba(23, 23, 23, 0.14)",
        itemText: "#171717",
        // 占位文字：antd 默认 ≈ 38% 黑，在白底上只有 2.4:1，读不出来。
        // 这里提到 4.7:1（WCAG AA 正文），与 canvas-theme 的 placeholder 同档。
        placeholder: "rgba(17, 24, 39, 0.55)",
        tableSelectedBg: "rgba(17, 17, 17, 0.05)",
        tableSelectedHoverBg: "rgba(17, 17, 17, 0.08)",
    },
    dark: {
        primary: "#fafafa",
        primaryHover: "#ffffff",
        primaryText: "#171717",
        elevatedBg: "#1c1c1c",
        itemHoverBg: "rgba(255, 255, 255, 0.08)",
        itemSelectedBg: "rgba(255, 255, 255, 0.12)",
        itemSelectedHoverBg: "rgba(255, 255, 255, 0.16)",
        itemText: "#fafafa",
        placeholder: "rgba(255, 255, 255, 0.55)",
        tableSelectedBg: "rgba(255, 255, 255, 0.08)",
        tableSelectedHoverBg: "rgba(255, 255, 255, 0.12)",
    },
};

export function getAntThemeConfig(dark: boolean): ThemeConfig {
    const color = dark ? neutral.dark : neutral.light;

    return {
        algorithm: dark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
        cssVar: { key: dark ? "infinite-canvas-dark" : "infinite-canvas-light" },
        token: {
            colorPrimary: color.primary,
            colorInfo: color.primary,
            colorLink: color.primary,
            colorLinkHover: color.primaryHover,
            colorLinkActive: color.primary,
            colorTextLightSolid: color.primaryText,
            colorTextPlaceholder: color.placeholder,
            colorBgElevated: color.elevatedBg,
            controlItemBgHover: color.itemHoverBg,
            controlItemBgActive: color.itemSelectedBg,
            controlItemBgActiveHover: color.itemSelectedHoverBg,
            // 与 styles/tokens.css 的 Primitive 层对齐，避免 antd 与 Tailwind 各用一套圆角 / 行高。
            borderRadius: 8,
            borderRadiusSM: 6,
            borderRadiusLG: 12,
            // 密度：控件高度与 tokens.css 的 28 / 32 / 36 三档对齐。
            // SM 是画布面板里的紧凑控件，MD 是设置页常规控件，LG 是主操作。
            controlHeight: 32,
            controlHeightSM: 28,
            controlHeightLG: 36,
            fontSize: 14,
            fontSizeSM: 12,
            fontSizeLG: 16,
            lineHeight: 1.5715,
            // 动效：150ms ease，无弹跳（antd 默认 ease-in-out + 0.2s）。
            motionDurationFast: "0.1s",
            motionDurationMid: "0.15s",
            motionDurationSlow: "0.15s",
            motionEaseInOut: "ease",
            motionEaseOut: "ease",
            motionEaseInOutCirc: "ease",
        },
        components: {
            Button: {
                primaryShadow: "none",
            },
            Dropdown: {
                colorBgElevated: color.elevatedBg,
                colorText: color.itemText,
                controlItemBgHover: color.itemHoverBg,
                controlItemBgActive: color.itemSelectedBg,
                controlItemBgActiveHover: color.itemSelectedHoverBg,
            },
            Menu: {
                popupBg: color.elevatedBg,
                itemActiveBg: color.itemSelectedBg,
                itemHoverBg: color.itemHoverBg,
                itemSelectedBg: color.itemSelectedBg,
                itemSelectedColor: color.itemText,
                darkPopupBg: neutral.dark.elevatedBg,
                darkItemHoverBg: neutral.dark.itemHoverBg,
                darkItemSelectedBg: neutral.dark.itemSelectedBg,
                darkItemSelectedColor: neutral.dark.itemText,
            },
            Select: {
                optionActiveBg: color.itemHoverBg,
                optionSelectedBg: color.itemSelectedBg,
                optionSelectedColor: color.itemText,
            },
            Table: {
                rowSelectedBg: color.tableSelectedBg,
                rowSelectedHoverBg: color.tableSelectedHoverBg,
            },
        },
    };
}
