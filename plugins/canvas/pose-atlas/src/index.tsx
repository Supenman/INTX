import { definePlugin, useCallback, useEffect, useMemo, useState } from "@infinite-canvas/plugin-sdk";
import type { CanvasNodeContentProps } from "@infinite-canvas/plugin-sdk";

import {
    ATLAS_SOURCE_STORAGE_KEY,
    DEFAULT_ATLAS_BASE_URL,
    isLocalBaseUrl,
    loadCostumeDataset,
    loadFaceDataset,
    loadPoseDataset,
    normalizeAtlasBaseUrl,
    resolveAssetUrl,
    type AtlasCollection,
    type CostumeDataset,
    type CostumeEntry,
    type FaceDataset,
    type FaceEntry,
    type PoseDataset,
    type PoseEntry,
    type PoseVariant,
} from "./data";
import css from "./styles.css";

const PAGE_SIZE = 48;
const FAVORITES_STORAGE_KEY = "pose-atlas:favorites:v1";

type AtlasTab = AtlasCollection | "favorites";

type FavoriteAtlasItem = {
    key: string;
    collection: AtlasCollection;
    itemId: string;
    label: string;
    badge: string;
    thumbUrl: string;
    fullUrl: string;
    angle?: string;
    variants?: PoseVariant[];
    aspectRatio?: string;
    savedAt: number;
};

const COLLECTION_TAG_LABELS: Record<AtlasCollection, string> = {
    pose: "姿势参考",
    costume: "衣装参考",
    face: "人像参考",
};

const ANGLE_LABELS: Record<string, string> = {
    front: "正面",
    diagonal: "斜侧",
    side: "侧面",
    high: "俯视",
    low: "仰视",
};

type SelectedAtlasMeta = {
    collection: AtlasCollection;
    itemId: string;
    label: string;
    badge: string;
    angle?: string;
    variants?: PoseVariant[];
    aspectRatio?: string;
};

function PoseAtlasNode({ ctx }: CanvasNodeContentProps) {
    const meta = ctx.node.metadata || {};
    const selectedUrl = typeof meta.content === "string" ? meta.content : "";
    const selectedInfo = meta.poseAtlas as SelectedAtlasMeta | undefined;
    const browsing = Boolean(meta.browsing) || !selectedUrl;

    const [baseUrl, setBaseUrl] = useState<string>(DEFAULT_ATLAS_BASE_URL);
    const [sourceDraft, setSourceDraft] = useState<string>(DEFAULT_ATLAS_BASE_URL);
    const [showSourceEditor, setShowSourceEditor] = useState(false);

    const [tab, setTab] = useState<AtlasTab>(selectedInfo?.collection || "pose");
    const [favorites, setFavorites] = useState<FavoriteAtlasItem[]>([]);
    const [query, setQuery] = useState("");
    const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

    const [poseData, setPoseData] = useState<PoseDataset | null>(null);
    const [costumeData, setCostumeData] = useState<CostumeDataset | null>(null);
    const [faceData, setFaceData] = useState<FaceDataset | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string>("");

    const [poseSeries, setPoseSeries] = useState<string>("all");
    const [poseAngle, setPoseAngle] = useState<string>("front");
    const [costumeCat, setCostumeCat] = useState<string>("all");
    const [costumeGroup, setCostumeGroup] = useState<string>("all");
    const [faceSection, setFaceSection] = useState<string>("all");
    const [faceHair, setFaceHair] = useState<string>("all");

    useEffect(() => {
        let alive = true;
        void ctx.storage.get<string>(ATLAS_SOURCE_STORAGE_KEY).then((saved) => {
            if (!alive || !saved) return;
            const norm = normalizeAtlasBaseUrl(saved);
            setBaseUrl(norm);
            setSourceDraft(norm);
        });
        void ctx.storage.get<FavoriteAtlasItem[]>(FAVORITES_STORAGE_KEY).then((savedFavs) => {
            if (!alive || !Array.isArray(savedFavs)) return;
            setFavorites(savedFavs);
        });
        return () => {
            alive = false;
        };
    }, [ctx.storage]);

    const fetchActiveTab = useCallback(
        async (targetTab: AtlasCollection, targetBase: string) => {
            setLoading(true);
            setError("");
            try {
                if (targetTab === "pose") {
                    const data = await loadPoseDataset(targetBase);
                    setPoseData(data);
                } else if (targetTab === "costume") {
                    const data = await loadCostumeDataset(targetBase);
                    setCostumeData(data);
                } else {
                    const data = await loadFaceDataset(targetBase);
                    setFaceData(data);
                }
            } catch (err) {
                setError(err instanceof Error ? err.message : "加载图鉴索引失败");
            } finally {
                setLoading(false);
            }
        },
        [],
    );

    useEffect(() => {
        if (!browsing || tab === "favorites") return;
        if (tab === "pose" && poseData) return;
        if (tab === "costume" && costumeData) return;
        if (tab === "face" && faceData) return;
        void fetchActiveTab(tab, baseUrl);
    }, [baseUrl, browsing, costumeData, faceData, fetchActiveTab, poseData, tab]);

    useEffect(() => {
        setVisibleCount(PAGE_SIZE);
    }, [tab, query, poseSeries, costumeCat, costumeGroup, faceSection, faceHair]);

    const saveBaseUrl = async () => {
        const next = normalizeAtlasBaseUrl(sourceDraft);
        setBaseUrl(next);
        setSourceDraft(next);
        setPoseData(null);
        setCostumeData(null);
        setFaceData(null);
        setShowSourceEditor(false);
        await ctx.storage.set(ATLAS_SOURCE_STORAGE_KEY, next);
        if (tab !== "favorites") void fetchActiveTab(tab, next);
    };

    const pickPose = (pose: PoseEntry) => {
        const variant = pose.variants.find((v) => v.angle === poseAngle) || pose.variants[0];
        if (!variant) return;
        const fullUrl = resolveAssetUrl(baseUrl, variant.full);
        const label = pose.names.zh || pose.names.en || pose.no;
        ctx.updateMetadata({
            content: fullUrl,
            browsing: false,
            poseAtlas: {
                collection: "pose",
                itemId: pose.id,
                label,
                badge: `姿势 · ${pose.no}`,
                angle: variant.angle,
                variants: pose.variants,
                aspectRatio: "3 / 4",
            } satisfies SelectedAtlasMeta,
        });
        ctx.updateNode({ title: `${pose.no} ${label}`.slice(0, 32) });
    };

    const pickCostume = (costume: CostumeEntry) => {
        const fullUrl = resolveAssetUrl(baseUrl, costume.image);
        const tagPreview = costume.tags.slice(0, 4).join(" / ");
        const label = tagPreview ? `${costume.id} · ${tagPreview}` : costume.id;
        ctx.updateMetadata({
            content: fullUrl,
            browsing: false,
            poseAtlas: {
                collection: "costume",
                itemId: costume.id,
                label,
                badge: `衣装 · ${costume.id}`,
                aspectRatio: "2 / 3",
            } satisfies SelectedAtlasMeta,
        });
        ctx.updateNode({ title: `衣装 ${costume.id}` });
    };

    const pickFace = (face: FaceEntry) => {
        const fullUrl = isLocalBaseUrl(baseUrl)
            ? resolveAssetUrl(baseUrl, face.full)
            : face.full_remote || resolveAssetUrl(baseUrl, face.full);
        const secLabel = face.sec === "face" ? "脸部" : "造型";
        const label = face.style ? `${secLabel} · ${face.style}` : `${secLabel} · ${face.id}`;
        ctx.updateMetadata({
            content: fullUrl,
            browsing: false,
            poseAtlas: {
                collection: "face",
                itemId: face.id,
                label,
                badge: `人像 · ${secLabel}`,
                aspectRatio: "4 / 5",
            } satisfies SelectedAtlasMeta,
        });
        ctx.updateNode({ title: `${secLabel} ${face.id}` });
    };

    const switchPoseAngle = (angle: string) => {
        if (!selectedInfo?.variants?.length) return;
        const variant = selectedInfo.variants.find((v) => v.angle === angle);
        if (!variant) return;
        ctx.updateMetadata({
            content: resolveAssetUrl(baseUrl, variant.full),
            poseAtlas: { ...selectedInfo, angle },
        });
    };

    const filteredPoses = useMemo(() => {
        if (!poseData) return [];
        const q = query.trim().toLowerCase();
        return poseData.poses.filter((item) => {
            if (poseSeries !== "all" && item.series !== poseSeries) return false;
            if (!q) return true;
            return (
                item.no.toLowerCase().includes(q) ||
                item.category.toLowerCase().includes(q) ||
                item.names.zh.toLowerCase().includes(q) ||
                item.names.en.toLowerCase().includes(q) ||
                item.names.ja.toLowerCase().includes(q)
            );
        });
    }, [poseData, poseSeries, query]);

    const filteredCostumes = useMemo(() => {
        if (!costumeData) return [];
        const q = query.trim().toLowerCase();
        return costumeData.costumes.filter((item) => {
            if (costumeCat !== "all" && item.cat !== costumeCat) return false;
            if (costumeGroup !== "all" && item.group !== costumeGroup) return false;
            if (!q) return true;
            return (
                item.id.toLowerCase().includes(q) ||
                item.main.toLowerCase().includes(q) ||
                item.color.toLowerCase().includes(q) ||
                item.tags.some((tag) => tag.toLowerCase().includes(q))
            );
        });
    }, [costumeCat, costumeData, costumeGroup, query]);

    const filteredFaces = useMemo(() => {
        if (!faceData) return [];
        const q = query.trim().toLowerCase();
        return faceData.images.filter((item) => {
            if (faceSection !== "all" && item.sec !== faceSection) return false;
            if (faceHair !== "all" && item.hair !== faceHair) return false;
            if (!q) return true;
            return (
                item.id.toLowerCase().includes(q) ||
                item.sec.toLowerCase().includes(q) ||
                item.hair.toLowerCase().includes(q) ||
                (item.style || "").toLowerCase().includes(q)
            );
        });
    }, [faceData, faceHair, faceSection, query]);

    const themeVars = {
        background: ctx.theme.node.fill,
        color: ctx.theme.node.text,
        "--pa-border": ctx.theme.node.stroke,
    } as Record<string, string>;

    const activeFavKey = selectedInfo ? `${selectedInfo.collection}:${selectedInfo.itemId}` : "";
    const isCurrentFavorited = Boolean(activeFavKey && favorites.some((f) => f.key === activeFavKey));

    const toggleFavoriteCurrent = async () => {
        if (!selectedInfo || !selectedUrl) return;
        const key = `${selectedInfo.collection}:${selectedInfo.itemId}`;
        const exists = favorites.some((f) => f.key === key);
        const next = exists
            ? favorites.filter((f) => f.key !== key)
            : [
                  {
                      key,
                      collection: selectedInfo.collection,
                      itemId: selectedInfo.itemId,
                      label: selectedInfo.label,
                      badge: selectedInfo.badge,
                      thumbUrl: selectedUrl,
                      fullUrl: selectedUrl,
                      angle: selectedInfo.angle,
                      variants: selectedInfo.variants,
                      aspectRatio: selectedInfo.aspectRatio,
                      savedAt: Date.now(),
                  },
                  ...favorites,
              ];
        setFavorites(next);
        await ctx.storage.set(FAVORITES_STORAGE_KEY, next);
    };

    const pickFavorite = (fav: FavoriteAtlasItem) => {
        ctx.updateMetadata({
            content: fav.fullUrl,
            browsing: false,
            poseAtlas: {
                collection: fav.collection,
                itemId: fav.itemId,
                label: fav.label,
                badge: fav.badge,
                angle: fav.angle,
                variants: fav.variants,
                aspectRatio: fav.aspectRatio || "3 / 4",
            } satisfies SelectedAtlasMeta,
        });
        ctx.updateNode({ title: fav.label.slice(0, 32) });
    };

    const filteredFavorites = useMemo(() => {
        const q = query.trim().toLowerCase();
        if (!q) return favorites;
        return favorites.filter((f) => `${f.label} ${f.badge} ${f.itemId}`.toLowerCase().includes(q));
    }, [favorites, query]);

    // 1. 已选参考图卡片态：干净展示大图 + 姿势五视角快切 + 一键收藏，整卡可直接拖移与连线
    if (!browsing && selectedUrl) {
        return (
            <div className="cnv-pa-root" style={themeVars}>
                <div className="cnv-pa-card" onDoubleClick={(e) => { e.stopPropagation(); ctx.updateMetadata({ browsing: true }); }}>
                    <img src={selectedUrl} alt={selectedInfo?.label || "PoseAtlas"} />
                    {selectedInfo?.badge ? (
                        <span
                            className="cnv-pa-badge"
                            style={{ background: `${ctx.theme.toolbar.panel}d9`, color: ctx.theme.node.text, border: `1px solid ${ctx.theme.toolbar.border}` }}
                        >
                            {selectedInfo.badge}
                        </span>
                    ) : null}
                    {selectedInfo ? (
                        <button
                            type="button"
                            data-canvas-no-drag
                            title={isCurrentFavorited ? "取消收藏" : "收藏此参考图"}
                            onClick={(e) => {
                                e.stopPropagation();
                                void toggleFavoriteCurrent();
                            }}
                            style={{
                                position: "absolute",
                                top: 10,
                                right: 10,
                                width: 28,
                                height: 28,
                                borderRadius: 999,
                                border: `1px solid ${ctx.theme.toolbar.border}`,
                                background: isCurrentFavorited ? ctx.theme.toolbar.activeBg : `${ctx.theme.toolbar.panel}d9`,
                                color: isCurrentFavorited ? ctx.theme.toolbar.activeText : ctx.theme.node.text,
                                cursor: "pointer",
                                display: "grid",
                                placeItems: "center",
                                fontSize: 13,
                            }}
                        >
                            {isCurrentFavorited ? "★" : "☆"}
                        </button>
                    ) : null}
                    {selectedInfo?.collection === "pose" && selectedInfo.variants && selectedInfo.variants.length > 1 ? (
                        <div
                            className="cnv-pa-angles"
                            data-canvas-no-drag
                            style={{ background: `${ctx.theme.toolbar.panel}d9`, border: `1px solid ${ctx.theme.toolbar.border}` }}
                        >
                            {selectedInfo.variants.map((v) => {
                                const active = v.angle === selectedInfo.angle;
                                return (
                                    <button
                                        key={v.angle}
                                        type="button"
                                        className="cnv-pa-angle-btn"
                                        style={
                                            active
                                                ? { background: ctx.theme.toolbar.activeBg, color: ctx.theme.toolbar.activeText }
                                                : { color: ctx.theme.node.muted }
                                        }
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            switchPoseAngle(v.angle);
                                        }}
                                    >
                                        {ANGLE_LABELS[v.angle] || v.angle}
                                    </button>
                                );
                            })}
                        </div>
                    ) : null}
                </div>
            </div>
        );
    }

    // 2. 图鉴浏览选择态：顶部栏可拖移，下方检索/列表区 data-canvas-no-zoom + data-canvas-no-drag 畅滑浏览
    const activeTotal = tab === "pose" ? filteredPoses.length : tab === "costume" ? filteredCostumes.length : tab === "face" ? filteredFaces.length : filteredFavorites.length;

    return (
        <div className="cnv-pa-root" style={themeVars}>
            <div className="cnv-pa-header" style={{ background: ctx.theme.node.panel }}>
                <div className="cnv-pa-tabs">
                    {(
                        [
                            { key: "pose", label: "姿势" },
                            { key: "costume", label: "衣装" },
                            { key: "face", label: "人像" },
                            { key: "favorites", label: favorites.length ? `★ 收藏(${favorites.length})` : "★ 收藏" },
                        ] as const
                    ).map((item) => {
                        const active = tab === item.key;
                        return (
                            <button
                                key={item.key}
                                type="button"
                                className="cnv-pa-tab"
                                style={
                                    active
                                        ? { background: ctx.theme.toolbar.activeBg, color: ctx.theme.toolbar.activeText }
                                        : { color: ctx.theme.node.muted }
                                }
                                onClick={() => setTab(item.key)}
                            >
                                {item.label}
                            </button>
                        );
                    })}
                </div>
                <button
                    type="button"
                    className="cnv-pa-icon-btn"
                    style={{ color: ctx.theme.node.muted }}
                    title="配置图鉴源地址（默认官方 GitHub Pages，可换镜像或本地服务）"
                    onClick={() => setShowSourceEditor((v) => !v)}
                >
                    源
                </button>
                {selectedUrl ? (
                    <button
                        type="button"
                        className="cnv-pa-icon-btn"
                        style={{ color: ctx.theme.node.text }}
                        onClick={() => ctx.updateMetadata({ browsing: false })}
                    >
                        返回
                    </button>
                ) : null}
            </div>

            <div className="cnv-pa-body" data-canvas-no-zoom data-canvas-no-drag>
                {showSourceEditor ? (
                    <div className="cnv-pa-controls" style={{ background: ctx.theme.node.panel }}>
                        <div className="cnv-pa-row">
                            <input
                                type="text"
                                className="cnv-pa-input"
                                value={sourceDraft}
                                onChange={(e) => setSourceDraft(e.target.value)}
                                placeholder={DEFAULT_ATLAS_BASE_URL}
                                style={{ background: ctx.theme.node.fill, color: ctx.theme.node.text }}
                            />
                            <button
                                type="button"
                                className="cnv-pa-icon-btn"
                                style={{ background: ctx.theme.toolbar.activeBg, color: ctx.theme.toolbar.activeText, borderColor: "transparent" }}
                                onClick={() => void saveBaseUrl()}
                            >
                                应用
                            </button>
                        </div>
                    </div>
                ) : null}

                <div className="cnv-pa-controls">
                    <div className="cnv-pa-row">
                        <input
                            type="text"
                            className="cnv-pa-input"
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder={tab === "pose" ? "搜索姿势名 / 编号（如 P001、坐姿）" : tab === "costume" ? "搜索编号 / 标签（如 dress、black）" : "搜索编号 / 发型 / 风格"}
                            style={{ background: ctx.theme.node.panel, color: ctx.theme.node.text }}
                        />
                        {tab === "pose" ? (
                            <select
                                className="cnv-pa-select"
                                value={poseAngle}
                                onChange={(e) => setPoseAngle(e.target.value)}
                                style={{ background: ctx.theme.node.panel, color: ctx.theme.node.text }}
                            >
                                {Object.entries(ANGLE_LABELS).map(([k, label]) => (
                                    <option key={k} value={k}>
                                        {label}
                                    </option>
                                ))}
                            </select>
                        ) : null}
                        {tab === "costume" && costumeData ? (
                            <select
                                className="cnv-pa-select"
                                value={costumeGroup}
                                onChange={(e) => setCostumeGroup(e.target.value)}
                                style={{ background: ctx.theme.node.panel, color: ctx.theme.node.text }}
                            >
                                <option value="all">全部品类</option>
                                {costumeData.groups.map((g) => (
                                    <option key={g.key} value={g.key}>
                                        {g.names.zh}
                                    </option>
                                ))}
                            </select>
                        ) : null}
                        {tab === "face" && faceData ? (
                            <select
                                className="cnv-pa-select"
                                value={faceHair}
                                onChange={(e) => setFaceHair(e.target.value)}
                                style={{ background: ctx.theme.node.panel, color: ctx.theme.node.text }}
                            >
                                <option value="all">全部发型</option>
                                {faceData.hairs.map((h) => (
                                    <option key={h.key} value={h.key}>
                                        {h.names.zh}
                                    </option>
                                ))}
                            </select>
                        ) : null}
                    </div>

                    {tab === "pose" && poseData ? (
                        <div className="cnv-pa-chips">
                            <button
                                type="button"
                                className="cnv-pa-chip"
                                style={poseSeries === "all" ? { background: ctx.theme.toolbar.activeBg, color: ctx.theme.toolbar.activeText, borderColor: "transparent" } : { color: ctx.theme.node.muted }}
                                onClick={() => setPoseSeries("all")}
                            >
                                全部 ({poseData.poses.length})
                            </button>
                            {poseData.series.map((s) => (
                                <button
                                    key={s.key}
                                    type="button"
                                    className="cnv-pa-chip"
                                    style={poseSeries === s.key ? { background: ctx.theme.toolbar.activeBg, color: ctx.theme.toolbar.activeText, borderColor: "transparent" } : { color: ctx.theme.node.muted }}
                                    onClick={() => setPoseSeries(s.key)}
                                >
                                    {s.short?.zh || s.names.zh} ({s.poseCount})
                                </button>
                            ))}
                        </div>
                    ) : null}

                    {tab === "costume" && costumeData ? (
                        <div className="cnv-pa-chips">
                            <button
                                type="button"
                                className="cnv-pa-chip"
                                style={costumeCat === "all" ? { background: ctx.theme.toolbar.activeBg, color: ctx.theme.toolbar.activeText, borderColor: "transparent" } : { color: ctx.theme.node.muted }}
                                onClick={() => setCostumeCat("all")}
                            >
                                全部 ({costumeData.costumes.length})
                            </button>
                            {costumeData.categories.map((c) => (
                                <button
                                    key={c.key}
                                    type="button"
                                    className="cnv-pa-chip"
                                    style={costumeCat === c.key ? { background: ctx.theme.toolbar.activeBg, color: ctx.theme.toolbar.activeText, borderColor: "transparent" } : { color: ctx.theme.node.muted }}
                                    onClick={() => setCostumeCat(c.key)}
                                >
                                    {c.names.zh} ({c.count})
                                </button>
                            ))}
                        </div>
                    ) : null}

                    {tab === "face" && faceData ? (
                        <div className="cnv-pa-chips">
                            <button
                                type="button"
                                className="cnv-pa-chip"
                                style={faceSection === "all" ? { background: ctx.theme.toolbar.activeBg, color: ctx.theme.toolbar.activeText, borderColor: "transparent" } : { color: ctx.theme.node.muted }}
                                onClick={() => setFaceSection("all")}
                            >
                                全部 ({faceData.images.length})
                            </button>
                            {faceData.sections.map((s) => (
                                <button
                                    key={s.key}
                                    type="button"
                                    className="cnv-pa-chip"
                                    style={faceSection === s.key ? { background: ctx.theme.toolbar.activeBg, color: ctx.theme.toolbar.activeText, borderColor: "transparent" } : { color: ctx.theme.node.muted }}
                                    onClick={() => setFaceSection(s.key)}
                                >
                                    {s.names.zh} ({s.count})
                                </button>
                            ))}
                        </div>
                    ) : null}
                </div>

                <div className="cnv-pa-grid-wrap" onWheel={(e) => e.stopPropagation()}>
                    {loading ? (
                        <div className="cnv-pa-center" style={{ color: ctx.theme.node.muted }}>
                            正在加载在线图鉴索引…
                        </div>
                    ) : error ? (
                        <div className="cnv-pa-center" style={{ color: ctx.theme.node.muted }}>
                            <div>图鉴加载失败（{error}）</div>
                            <button
                                type="button"
                                className="cnv-pa-icon-btn"
                                style={{ color: ctx.theme.node.text }}
                                onClick={() => void fetchActiveTab(tab, baseUrl)}
                            >
                                重试
                            </button>
                        </div>
                    ) : activeTotal === 0 ? (
                        <div className="cnv-pa-center" style={{ color: ctx.theme.node.muted }}>
                            没有匹配的参考图
                        </div>
                    ) : (
                        <>
                            <div className="cnv-pa-grid">
                                {tab === "pose"
                                    ? filteredPoses.slice(0, visibleCount).map((pose) => {
                                          const variant = pose.variants.find((v) => v.angle === poseAngle) || pose.variants[0];
                                          const thumbUrl = variant ? resolveAssetUrl(baseUrl, variant.thumb) : "";
                                          return (
                                              <button
                                                  key={pose.id}
                                                  type="button"
                                                  className="cnv-pa-item"
                                                  style={{ color: ctx.theme.node.text }}
                                                  title={pose.names.zh}
                                                  onClick={() => pickPose(pose)}
                                              >
                                                  <div className="cnv-pa-thumb" style={{ aspectRatio: "3 / 4" }}>
                                                      <img src={thumbUrl} alt={pose.names.zh} loading="lazy" decoding="async" />
                                                  </div>
                                                  <div className="cnv-pa-meta">{pose.no} · {pose.names.zh}</div>
                                              </button>
                                          );
                                      })
                                    : null}

                                {tab === "costume"
                                    ? filteredCostumes.slice(0, visibleCount).map((costume) => (
                                          <button
                                              key={costume.id}
                                              type="button"
                                              className="cnv-pa-item"
                                              style={{ color: ctx.theme.node.text }}
                                              title={`${costume.id} · ${costume.tags.join(", ")}`}
                                              onClick={() => pickCostume(costume)}
                                          >
                                              <div className="cnv-pa-thumb" style={{ aspectRatio: "2 / 3" }}>
                                                  <img src={resolveAssetUrl(baseUrl, costume.thumb)} alt={costume.id} loading="lazy" decoding="async" />
                                              </div>
                                              <div className="cnv-pa-meta">{costume.id} · {costume.main}</div>
                                          </button>
                                      ))
                                    : null}

                                {tab === "face"
                                    ? filteredFaces.slice(0, visibleCount).map((face) => (
                                          <button
                                              key={face.id}
                                              type="button"
                                              className="cnv-pa-item"
                                              style={{ color: ctx.theme.node.text }}
                                              title={face.style || face.id}
                                              onClick={() => pickFace(face)}
                                          >
                                              <div className="cnv-pa-thumb" style={{ aspectRatio: "4 / 5" }}>
                                                  <img
                                                      src={resolveAssetUrl(baseUrl, face.thumb) || face.thumb_remote || ""}
                                                      alt={face.id}
                                                      loading="lazy"
                                                      decoding="async"
                                                  />
                                              </div>
                                              <div className="cnv-pa-meta">{face.sec === "face" ? "脸部" : "造型"} · {face.id.slice(0, 6)}</div>
                                          </button>
                                      ))
                                    : null}

                                {tab === "favorites"
                                    ? filteredFavorites.slice(0, visibleCount).map((fav) => (
                                          <button
                                              key={fav.key}
                                              type="button"
                                              className="cnv-pa-item"
                                              style={{ color: ctx.theme.node.text }}
                                              title={fav.label}
                                              onClick={() => pickFavorite(fav)}
                                          >
                                              <div className="cnv-pa-thumb" style={{ aspectRatio: fav.aspectRatio || "3 / 4" }}>
                                                  <img src={fav.thumbUrl} alt={fav.label} loading="lazy" decoding="async" />
                                              </div>
                                              <div className="cnv-pa-meta">{fav.badge} · {fav.label}</div>
                                          </button>
                                      ))
                                    : null}
                            </div>

                            {visibleCount < activeTotal ? (
                                <div style={{ display: "flex", justifyContent: "center", paddingTop: 10 }}>
                                    <button
                                        type="button"
                                        className="cnv-pa-icon-btn"
                                        style={{ color: ctx.theme.node.text }}
                                        onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                                    >
                                        加载更多（{visibleCount} / {activeTotal}）
                                    </button>
                                </div>
                            ) : null}
                        </>
                    )}
                </div>
            </div>

            <div className="cnv-pa-footer">
                <span>共 {activeTotal} 项 · 点击卡片即选为参考图</span>
                <span>索引源：RuiC-PoseAtlas</span>
            </div>
        </div>
    );
}

export default definePlugin({
    id: "pose-atlas",
    name: "参考图鉴 (PoseAtlas)",
    version: "1.1.0",
    description: "在线按需浏览姿势 / 衣装 / 人像三图鉴（RuiC-PoseAtlas），零图片打包，可直接连线作参考图",
    css,
    nodes: [
        {
            type: "pose-atlas:ref",
            title: "参考图鉴",
            icon: "🧍",
            description: "姿势 × 衣装 × 人像三图鉴参考节点",
            defaultSize: { width: 420, height: 520 },
            defaultMetadata: { content: "", browsing: true },
            minimapColor: "#14b8a6",
            hidePanel: true,
            resource: (node) => {
                const url = typeof node.metadata?.content === "string" ? node.metadata.content.trim() : "";
                return url ? { kind: "image", url } : null;
            },
            Content: PoseAtlasNode,
            toolbar: (ctx) => {
                const hasImage = Boolean(typeof ctx.node.metadata?.content === "string" && ctx.node.metadata.content);
                const browsing = Boolean(ctx.node.metadata?.browsing) || !hasImage;
                return [
                    {
                        id: "pa-toggle-browse",
                        title: browsing ? "返回已选参考图" : "打开图鉴库更换参考图",
                        label: browsing ? "看图" : "换图",
                        icon: browsing ? "🖼" : "📚",
                        active: browsing,
                        onClick: () => {
                            if (hasImage) ctx.updateMetadata({ browsing: !browsing });
                        },
                    },
                    ...(hasImage
                        ? [
                              {
                                  id: "pa-spawn-image",
                                  title: "在右侧派生为普通本地图片节点（卸载插件后仍保留）",
                                  label: "转图片节点",
                                  icon: "↗",
                                  onClick: () => {
                                      const url = String(ctx.node.metadata?.content || "");
                                      if (!url) return;
                                      ctx.applyOps([
                                          {
                                              type: "add_node",
                                              nodeType: "image",
                                              title: ctx.node.title || "参考图",
                                              x: ctx.node.position.x + ctx.node.width + 64,
                                              y: ctx.node.position.y,
                                              width: 320,
                                              height: 420,
                                              metadata: { content: url, status: "success" },
                                          },
                                      ]);
                                  },
                              },
                              ...(ctx.saveAsset
                                  ? [
                                        {
                                            id: "pa-save-asset",
                                            title: "保存到 INTX 资产库，方便跨项目复用角色/姿势参考",
                                            label: "存为资产",
                                            icon: "💾",
                                            onClick: () => {
                                                const url = String(ctx.node.metadata?.content || "");
                                                const info = ctx.node.metadata?.poseAtlas as SelectedAtlasMeta | undefined;
                                                if (!url) return;
                                                const colTag = info?.collection ? COLLECTION_TAG_LABELS[info.collection] : "参考图";
                                                ctx.saveAsset?.({
                                                    kind: "image",
                                                    title: ctx.node.title || info?.label || "PoseAtlas 参考图",
                                                    url,
                                                    tags: ["PoseAtlas", colTag],
                                                    source: "PoseAtlas",
                                                });
                                            },
                                        },
                                    ]
                                  : []),
                              ...(() => {
                                  const info = ctx.node.metadata?.poseAtlas as SelectedAtlasMeta | undefined;
                                  if (info?.collection !== "pose" || !info.variants || info.variants.length <= 1) return [];
                                  return [
                                      {
                                          id: "pa-fanout-angles",
                                          title: "将当前姿势的 5 个视角一键展开为独立图片节点，方便多角度分镜参考",
                                          label: `展开${info.variants.length}视角`,
                                          icon: "🧩",
                                          onClick: () => {
                                              const variants = info.variants || [];
                                              const baseX = ctx.node.position.x + ctx.node.width + 64;
                                              const baseY = ctx.node.position.y;
                                              ctx.applyOps(
                                                  variants.map((v, idx) => ({
                                                      type: "add_node" as const,
                                                      nodeType: "image" as const,
                                                      title: `${info.label} · ${ANGLE_LABELS[v.angle] || v.angle}`.slice(0, 32),
                                                      x: baseX + idx * 340,
                                                      y: baseY,
                                                      width: 300,
                                                      height: 400,
                                                      metadata: {
                                                          content: resolveAssetUrl(DEFAULT_ATLAS_BASE_URL, v.full),
                                                          status: "success",
                                                      },
                                                  })),
                                              );
                                          },
                                      },
                                  ];
                              })(),
                          ]
                        : []),
                ];
            },
        },
    ],
});
