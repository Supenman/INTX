function ce(){let t=globalThis.InfiniteCanvasRuntime;if(!t)throw new Error("[plugin-sdk] Infinite Canvas \u8FD0\u884C\u65F6\u672A\u5C31\u7EEA:\u8BF7\u5728\u753B\u5E03\u5BBF\u4E3B\u4E2D\u52A0\u8F7D\u672C\u63D2\u4EF6");return t}function w(){return ce().React}var p=((...t)=>w().useState(...t)),I=((...t)=>w().useEffect(...t));var N=((...t)=>w().useMemo(...t)),_=((...t)=>w().useCallback(...t));var S="https://hruiccc.github.io/RuiC-PoseAtlas",B="pose-atlas-base-url";function C(t){let o=(t||"").trim().replace(/\/+$/,"");return!o||!/^https?:\/\//i.test(o)?S:o}function v(t,o){return o?/^https?:\/\//i.test(o)?o:`${C(t)}/${o.replace(/^\/+/,"")}`:""}var h={pose:new Map,costume:new Map,face:new Map};async function j(t){let o=await fetch(t,{cache:"force-cache"});if(!o.ok)throw new Error(`HTTP ${o.status}`);return await o.json()}function pe(t){let o=C(t),i=h.pose.get(o);return i||(i=j(`${o}/data/poses.json`).catch(a=>{throw h.pose.delete(o),a}),h.pose.set(o,i)),i}function de(t){let o=C(t),i=h.costume.get(o);return i||(i=j(`${o}/data/costumes.json`).catch(a=>{throw h.costume.delete(o),a}),h.costume.set(o,i)),i}function ue(t){let o=C(t),i=h.face.get(o);return i||(i=j(`${o}/data/faces.json`).catch(a=>{throw h.face.delete(o),a}),h.face.set(o,i)),i}function ge(t){return/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?/i.test(t)}var me=`.cnv-pa-root {
    position: relative;
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    border-radius: 14px;
    overflow: hidden;
    font-size: 12px;
    box-sizing: border-box;
    user-select: none;
}

.cnv-pa-card {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 100%;
    overflow: hidden;
    cursor: grab;
}

.cnv-pa-card:active {
    cursor: grabbing;
}

.cnv-pa-card img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    pointer-events: none;
    display: block;
}

.cnv-pa-badge {
    position: absolute;
    left: 10px;
    top: 10px;
    z-index: 4;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    max-width: calc(100% - 20px);
    padding: 3px 9px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 500;
    backdrop-filter: blur(8px);
    pointer-events: none;
}

.cnv-pa-angles {
    position: absolute;
    left: 10px;
    right: 10px;
    bottom: 10px;
    z-index: 5;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 4px;
    padding: 4px;
    border-radius: 10px;
    backdrop-filter: blur(10px);
}

.cnv-pa-angle-btn {
    border: 1px solid transparent;
    border-radius: 7px;
    padding: 3px 8px;
    font-size: 11px;
    cursor: pointer;
    background: transparent;
    transition: opacity 0.12s ease, background 0.12s ease;
}

.cnv-pa-angle-btn:hover {
    opacity: 0.92;
}

.cnv-pa-header {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 10px 12px 8px;
    border-bottom: 1px solid var(--pa-border);
    cursor: grab;
    flex-shrink: 0;
}

.cnv-pa-header:active {
    cursor: grabbing;
}

.cnv-pa-tabs {
    display: flex;
    align-items: center;
    gap: 4px;
    flex: 1;
    min-width: 0;
}

.cnv-pa-tab {
    border: 1px solid transparent;
    border-radius: 8px;
    padding: 4px 9px;
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    background: transparent;
    white-space: nowrap;
}

.cnv-pa-icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 26px;
    padding: 0 8px;
    border-radius: 7px;
    border: 1px solid var(--pa-border);
    background: transparent;
    cursor: pointer;
    font-size: 11px;
    white-space: nowrap;
}

.cnv-pa-body {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    overflow: hidden;
}

.cnv-pa-controls {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 8px 12px;
    border-bottom: 1px solid var(--pa-border);
    flex-shrink: 0;
}

.cnv-pa-row {
    display: flex;
    align-items: center;
    gap: 6px;
}

.cnv-pa-input,
.cnv-pa-select {
    height: 28px;
    border-radius: 8px;
    border: 1px solid var(--pa-border);
    padding: 0 8px;
    font-size: 12px;
    outline: none;
    box-sizing: border-box;
    min-width: 0;
}

.cnv-pa-input {
    flex: 1;
}

.cnv-pa-chips {
    display: flex;
    align-items: center;
    gap: 4px;
    overflow-x: auto;
    padding-bottom: 2px;
    scrollbar-width: thin;
}

.cnv-pa-chip {
    border: 1px solid var(--pa-border);
    border-radius: 999px;
    padding: 2px 8px;
    font-size: 11px;
    cursor: pointer;
    background: transparent;
    white-space: nowrap;
    flex-shrink: 0;
}

.cnv-pa-grid-wrap {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 10px 12px;
    scrollbar-width: thin;
}

.cnv-pa-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
}

.cnv-pa-item {
    display: flex;
    flex-direction: column;
    border-radius: 10px;
    border: 1px solid var(--pa-border);
    overflow: hidden;
    cursor: pointer;
    background: transparent;
    padding: 0;
    text-align: left;
    transition: transform 0.12s ease, border-color 0.12s ease;
}

.cnv-pa-item:hover {
    transform: translateY(-1px);
}

.cnv-pa-thumb {
    width: 100%;
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(128, 128, 128, 0.08);
}

.cnv-pa-thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
}

.cnv-pa-meta {
    padding: 5px 6px;
    font-size: 11px;
    line-height: 1.3;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.cnv-pa-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 6px 12px;
    border-top: 1px solid var(--pa-border);
    font-size: 11px;
    opacity: 0.72;
    flex-shrink: 0;
}

.cnv-pa-center {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    height: 100%;
    padding: 20px;
    text-align: center;
}
`;var X=Symbol.for("infinite-canvas.jsx.fragment");function Ie(t,o,i){let a=w(),g=t===X?a.Fragment:t,d=i===void 0?o:{...o??{},key:i};return a.createElement(g,d)}function s(t,o,i){return Ie(t,o,i)}var r=s;var G=48,be="pose-atlas:favorites:v1",De={pose:"\u59FF\u52BF\u53C2\u8003",costume:"\u8863\u88C5\u53C2\u8003",face:"\u4EBA\u50CF\u53C2\u8003"},J={front:"\u6B63\u9762",diagonal:"\u659C\u4FA7",side:"\u4FA7\u9762",high:"\u4FEF\u89C6",low:"\u4EF0\u89C6"};function Fe({ctx:t}){let o=t.node.metadata||{},i=typeof o.content=="string"?o.content:"",a=o.poseAtlas,g=!!o.browsing||!i,[d,D]=p(S),[x,T]=p(S),[ye,O]=p(!1),[c,ve]=p(a?.collection||"pose"),[f,V]=p([]),[m,fe]=p(""),[R,q]=p(G),[k,Y]=p(null),[b,H]=p(null),[y,K]=p(null),[he,Q]=p(!1),[W,Z]=p(""),[A,ee]=p("all"),[U,ke]=p("front"),[P,te]=p("all"),[L,we]=p("all"),[E,ne]=p("all"),[$,Ce]=p("all");I(()=>{let e=!0;return t.storage.get(B).then(n=>{if(!e||!n)return;let l=C(n);D(l),T(l)}),t.storage.get(be).then(n=>{!e||!Array.isArray(n)||V(n)}),()=>{e=!1}},[t.storage]);let F=_(async(e,n)=>{Q(!0),Z("");try{if(e==="pose"){let l=await pe(n);Y(l)}else if(e==="costume"){let l=await de(n);H(l)}else{let l=await ue(n);K(l)}}catch(l){Z(l instanceof Error?l.message:"\u52A0\u8F7D\u56FE\u9274\u7D22\u5F15\u5931\u8D25")}finally{Q(!1)}},[]);I(()=>{!g||c==="favorites"||c==="pose"&&k||c==="costume"&&b||c==="face"&&y||F(c,d)},[d,g,b,y,F,k,c]),I(()=>{q(G)},[c,m,A,P,L,E,$]);let xe=async()=>{let e=C(x);D(e),T(e),Y(null),H(null),K(null),O(!1),await t.storage.set(B,e),c!=="favorites"&&F(c,e)},Re=e=>{let n=e.variants.find(Te=>Te.angle===U)||e.variants[0];if(!n)return;let l=v(d,n.full),u=e.names.zh||e.names.en||e.no;t.updateMetadata({content:l,browsing:!1,poseAtlas:{collection:"pose",itemId:e.id,label:u,badge:`\u59FF\u52BF \xB7 ${e.no}`,angle:n.angle,variants:e.variants,aspectRatio:"3 / 4"}}),t.updateNode({title:`${e.no} ${u}`.slice(0,32)})},Ae=e=>{let n=v(d,e.image),l=e.tags.slice(0,4).join(" / "),u=l?`${e.id} \xB7 ${l}`:e.id;t.updateMetadata({content:n,browsing:!1,poseAtlas:{collection:"costume",itemId:e.id,label:u,badge:`\u8863\u88C5 \xB7 ${e.id}`,aspectRatio:"2 / 3"}}),t.updateNode({title:`\u8863\u88C5 ${e.id}`})},Pe=e=>{let n=ge(d)?v(d,e.full):e.full_remote||v(d,e.full),l=e.sec==="face"?"\u8138\u90E8":"\u9020\u578B",u=e.style?`${l} \xB7 ${e.style}`:`${l} \xB7 ${e.id}`;t.updateMetadata({content:n,browsing:!1,poseAtlas:{collection:"face",itemId:e.id,label:u,badge:`\u4EBA\u50CF \xB7 ${l}`,aspectRatio:"4 / 5"}}),t.updateNode({title:`${l} ${e.id}`})},Ee=e=>{if(!a?.variants?.length)return;let n=a.variants.find(l=>l.angle===e);n&&t.updateMetadata({content:v(d,n.full),poseAtlas:{...a,angle:e}})},ae=N(()=>{if(!k)return[];let e=m.trim().toLowerCase();return k.poses.filter(n=>A!=="all"&&n.series!==A?!1:e?n.no.toLowerCase().includes(e)||n.category.toLowerCase().includes(e)||n.names.zh.toLowerCase().includes(e)||n.names.en.toLowerCase().includes(e)||n.names.ja.toLowerCase().includes(e):!0)},[k,A,m]),oe=N(()=>{if(!b)return[];let e=m.trim().toLowerCase();return b.costumes.filter(n=>P!=="all"&&n.cat!==P||L!=="all"&&n.group!==L?!1:e?n.id.toLowerCase().includes(e)||n.main.toLowerCase().includes(e)||n.color.toLowerCase().includes(e)||n.tags.some(l=>l.toLowerCase().includes(e)):!0)},[P,b,L,m]),se=N(()=>{if(!y)return[];let e=m.trim().toLowerCase();return y.images.filter(n=>E!=="all"&&n.sec!==E||$!=="all"&&n.hair!==$?!1:e?n.id.toLowerCase().includes(e)||n.sec.toLowerCase().includes(e)||n.hair.toLowerCase().includes(e)||(n.style||"").toLowerCase().includes(e):!0)},[y,$,E,m]),re={background:t.theme.node.fill,color:t.theme.node.text,"--pa-border":t.theme.node.stroke},ie=a?`${a.collection}:${a.itemId}`:"",z=!!(ie&&f.some(e=>e.key===ie)),Ne=async()=>{if(!a||!i)return;let e=`${a.collection}:${a.itemId}`,l=f.some(u=>u.key===e)?f.filter(u=>u.key!==e):[{key:e,collection:a.collection,itemId:a.itemId,label:a.label,badge:a.badge,thumbUrl:i,fullUrl:i,angle:a.angle,variants:a.variants,aspectRatio:a.aspectRatio,savedAt:Date.now()},...f];V(l),await t.storage.set(be,l)},Se=e=>{t.updateMetadata({content:e.fullUrl,browsing:!1,poseAtlas:{collection:e.collection,itemId:e.itemId,label:e.label,badge:e.badge,angle:e.angle,variants:e.variants,aspectRatio:e.aspectRatio||"3 / 4"}}),t.updateNode({title:e.label.slice(0,32)})},le=N(()=>{let e=m.trim().toLowerCase();return e?f.filter(n=>`${n.label} ${n.badge} ${n.itemId}`.toLowerCase().includes(e)):f},[f,m]);if(!g&&i)return s("div",{className:"cnv-pa-root",style:re,children:r("div",{className:"cnv-pa-card",onDoubleClick:e=>{e.stopPropagation(),t.updateMetadata({browsing:!0})},children:[s("img",{src:i,alt:a?.label||"PoseAtlas"}),a?.badge?s("span",{className:"cnv-pa-badge",style:{background:`${t.theme.toolbar.panel}d9`,color:t.theme.node.text,border:`1px solid ${t.theme.toolbar.border}`},children:a.badge}):null,a?s("button",{type:"button","data-canvas-no-drag":!0,title:z?"\u53D6\u6D88\u6536\u85CF":"\u6536\u85CF\u6B64\u53C2\u8003\u56FE",onClick:e=>{e.stopPropagation(),Ne()},style:{position:"absolute",top:10,right:10,width:28,height:28,borderRadius:999,border:`1px solid ${t.theme.toolbar.border}`,background:z?t.theme.toolbar.activeBg:`${t.theme.toolbar.panel}d9`,color:z?t.theme.toolbar.activeText:t.theme.node.text,cursor:"pointer",display:"grid",placeItems:"center",fontSize:13},children:z?"\u2605":"\u2606"}):null,a?.collection==="pose"&&a.variants&&a.variants.length>1?s("div",{className:"cnv-pa-angles","data-canvas-no-drag":!0,style:{background:`${t.theme.toolbar.panel}d9`,border:`1px solid ${t.theme.toolbar.border}`},children:a.variants.map(e=>{let n=e.angle===a.angle;return s("button",{type:"button",className:"cnv-pa-angle-btn",style:n?{background:t.theme.toolbar.activeBg,color:t.theme.toolbar.activeText}:{color:t.theme.node.muted},onClick:l=>{l.stopPropagation(),Ee(e.angle)},children:J[e.angle]||e.angle},e.angle)})}):null]})});let M=c==="pose"?ae.length:c==="costume"?oe.length:c==="face"?se.length:le.length;return r("div",{className:"cnv-pa-root",style:re,children:[r("div",{className:"cnv-pa-header",style:{background:t.theme.node.panel},children:[s("div",{className:"cnv-pa-tabs",children:[{key:"pose",label:"\u59FF\u52BF"},{key:"costume",label:"\u8863\u88C5"},{key:"face",label:"\u4EBA\u50CF"},{key:"favorites",label:f.length?`\u2605 \u6536\u85CF(${f.length})`:"\u2605 \u6536\u85CF"}].map(e=>{let n=c===e.key;return s("button",{type:"button",className:"cnv-pa-tab",style:n?{background:t.theme.toolbar.activeBg,color:t.theme.toolbar.activeText}:{color:t.theme.node.muted},onClick:()=>ve(e.key),children:e.label},e.key)})}),s("button",{type:"button",className:"cnv-pa-icon-btn",style:{color:t.theme.node.muted},title:"\u914D\u7F6E\u56FE\u9274\u6E90\u5730\u5740\uFF08\u9ED8\u8BA4\u5B98\u65B9 GitHub Pages\uFF0C\u53EF\u6362\u955C\u50CF\u6216\u672C\u5730\u670D\u52A1\uFF09",onClick:()=>O(e=>!e),children:"\u6E90"}),i?s("button",{type:"button",className:"cnv-pa-icon-btn",style:{color:t.theme.node.text},onClick:()=>t.updateMetadata({browsing:!1}),children:"\u8FD4\u56DE"}):null]}),r("div",{className:"cnv-pa-body","data-canvas-no-zoom":!0,"data-canvas-no-drag":!0,children:[ye?s("div",{className:"cnv-pa-controls",style:{background:t.theme.node.panel},children:r("div",{className:"cnv-pa-row",children:[s("input",{type:"text",className:"cnv-pa-input",value:x,onChange:e=>T(e.target.value),placeholder:S,style:{background:t.theme.node.fill,color:t.theme.node.text}}),s("button",{type:"button",className:"cnv-pa-icon-btn",style:{background:t.theme.toolbar.activeBg,color:t.theme.toolbar.activeText,borderColor:"transparent"},onClick:()=>void xe(),children:"\u5E94\u7528"})]})}):null,r("div",{className:"cnv-pa-controls",children:[r("div",{className:"cnv-pa-row",children:[s("input",{type:"text",className:"cnv-pa-input",value:m,onChange:e=>fe(e.target.value),placeholder:c==="pose"?"\u641C\u7D22\u59FF\u52BF\u540D / \u7F16\u53F7\uFF08\u5982 P001\u3001\u5750\u59FF\uFF09":c==="costume"?"\u641C\u7D22\u7F16\u53F7 / \u6807\u7B7E\uFF08\u5982 dress\u3001black\uFF09":"\u641C\u7D22\u7F16\u53F7 / \u53D1\u578B / \u98CE\u683C",style:{background:t.theme.node.panel,color:t.theme.node.text}}),c==="pose"?s("select",{className:"cnv-pa-select",value:U,onChange:e=>ke(e.target.value),style:{background:t.theme.node.panel,color:t.theme.node.text},children:Object.entries(J).map(([e,n])=>s("option",{value:e,children:n},e))}):null,c==="costume"&&b?r("select",{className:"cnv-pa-select",value:L,onChange:e=>we(e.target.value),style:{background:t.theme.node.panel,color:t.theme.node.text},children:[s("option",{value:"all",children:"\u5168\u90E8\u54C1\u7C7B"}),b.groups.map(e=>s("option",{value:e.key,children:e.names.zh},e.key))]}):null,c==="face"&&y?r("select",{className:"cnv-pa-select",value:$,onChange:e=>Ce(e.target.value),style:{background:t.theme.node.panel,color:t.theme.node.text},children:[s("option",{value:"all",children:"\u5168\u90E8\u53D1\u578B"}),y.hairs.map(e=>s("option",{value:e.key,children:e.names.zh},e.key))]}):null]}),c==="pose"&&k?r("div",{className:"cnv-pa-chips",children:[r("button",{type:"button",className:"cnv-pa-chip",style:A==="all"?{background:t.theme.toolbar.activeBg,color:t.theme.toolbar.activeText,borderColor:"transparent"}:{color:t.theme.node.muted},onClick:()=>ee("all"),children:["\u5168\u90E8 (",k.poses.length,")"]}),k.series.map(e=>r("button",{type:"button",className:"cnv-pa-chip",style:A===e.key?{background:t.theme.toolbar.activeBg,color:t.theme.toolbar.activeText,borderColor:"transparent"}:{color:t.theme.node.muted},onClick:()=>ee(e.key),children:[e.short?.zh||e.names.zh," (",e.poseCount,")"]},e.key))]}):null,c==="costume"&&b?r("div",{className:"cnv-pa-chips",children:[r("button",{type:"button",className:"cnv-pa-chip",style:P==="all"?{background:t.theme.toolbar.activeBg,color:t.theme.toolbar.activeText,borderColor:"transparent"}:{color:t.theme.node.muted},onClick:()=>te("all"),children:["\u5168\u90E8 (",b.costumes.length,")"]}),b.categories.map(e=>r("button",{type:"button",className:"cnv-pa-chip",style:P===e.key?{background:t.theme.toolbar.activeBg,color:t.theme.toolbar.activeText,borderColor:"transparent"}:{color:t.theme.node.muted},onClick:()=>te(e.key),children:[e.names.zh," (",e.count,")"]},e.key))]}):null,c==="face"&&y?r("div",{className:"cnv-pa-chips",children:[r("button",{type:"button",className:"cnv-pa-chip",style:E==="all"?{background:t.theme.toolbar.activeBg,color:t.theme.toolbar.activeText,borderColor:"transparent"}:{color:t.theme.node.muted},onClick:()=>ne("all"),children:["\u5168\u90E8 (",y.images.length,")"]}),y.sections.map(e=>r("button",{type:"button",className:"cnv-pa-chip",style:E===e.key?{background:t.theme.toolbar.activeBg,color:t.theme.toolbar.activeText,borderColor:"transparent"}:{color:t.theme.node.muted},onClick:()=>ne(e.key),children:[e.names.zh," (",e.count,")"]},e.key))]}):null]}),s("div",{className:"cnv-pa-grid-wrap",onWheel:e=>e.stopPropagation(),children:he?s("div",{className:"cnv-pa-center",style:{color:t.theme.node.muted},children:"\u6B63\u5728\u52A0\u8F7D\u5728\u7EBF\u56FE\u9274\u7D22\u5F15\u2026"}):W?r("div",{className:"cnv-pa-center",style:{color:t.theme.node.muted},children:[r("div",{children:["\u56FE\u9274\u52A0\u8F7D\u5931\u8D25\uFF08",W,"\uFF09"]}),s("button",{type:"button",className:"cnv-pa-icon-btn",style:{color:t.theme.node.text},onClick:()=>void F(c,d),children:"\u91CD\u8BD5"})]}):M===0?s("div",{className:"cnv-pa-center",style:{color:t.theme.node.muted},children:"\u6CA1\u6709\u5339\u914D\u7684\u53C2\u8003\u56FE"}):r(X,{children:[r("div",{className:"cnv-pa-grid",children:[c==="pose"?ae.slice(0,R).map(e=>{let n=e.variants.find(u=>u.angle===U)||e.variants[0],l=n?v(d,n.thumb):"";return r("button",{type:"button",className:"cnv-pa-item",style:{color:t.theme.node.text},title:e.names.zh,onClick:()=>Re(e),children:[s("div",{className:"cnv-pa-thumb",style:{aspectRatio:"3 / 4"},children:s("img",{src:l,alt:e.names.zh,loading:"lazy",decoding:"async"})}),r("div",{className:"cnv-pa-meta",children:[e.no," \xB7 ",e.names.zh]})]},e.id)}):null,c==="costume"?oe.slice(0,R).map(e=>r("button",{type:"button",className:"cnv-pa-item",style:{color:t.theme.node.text},title:`${e.id} \xB7 ${e.tags.join(", ")}`,onClick:()=>Ae(e),children:[s("div",{className:"cnv-pa-thumb",style:{aspectRatio:"2 / 3"},children:s("img",{src:v(d,e.thumb),alt:e.id,loading:"lazy",decoding:"async"})}),r("div",{className:"cnv-pa-meta",children:[e.id," \xB7 ",e.main]})]},e.id)):null,c==="face"?se.slice(0,R).map(e=>r("button",{type:"button",className:"cnv-pa-item",style:{color:t.theme.node.text},title:e.style||e.id,onClick:()=>Pe(e),children:[s("div",{className:"cnv-pa-thumb",style:{aspectRatio:"4 / 5"},children:s("img",{src:v(d,e.thumb)||e.thumb_remote||"",alt:e.id,loading:"lazy",decoding:"async"})}),r("div",{className:"cnv-pa-meta",children:[e.sec==="face"?"\u8138\u90E8":"\u9020\u578B"," \xB7 ",e.id.slice(0,6)]})]},e.id)):null,c==="favorites"?le.slice(0,R).map(e=>r("button",{type:"button",className:"cnv-pa-item",style:{color:t.theme.node.text},title:e.label,onClick:()=>Se(e),children:[s("div",{className:"cnv-pa-thumb",style:{aspectRatio:e.aspectRatio||"3 / 4"},children:s("img",{src:e.thumbUrl,alt:e.label,loading:"lazy",decoding:"async"})}),r("div",{className:"cnv-pa-meta",children:[e.badge," \xB7 ",e.label]})]},e.key)):null]}),R<M?s("div",{style:{display:"flex",justifyContent:"center",paddingTop:10},children:r("button",{type:"button",className:"cnv-pa-icon-btn",style:{color:t.theme.node.text},onClick:()=>q(e=>e+G),children:["\u52A0\u8F7D\u66F4\u591A\uFF08",R," / ",M,"\uFF09"]})}):null]})})]}),r("div",{className:"cnv-pa-footer",children:[r("span",{children:["\u5171 ",M," \u9879 \xB7 \u70B9\u51FB\u5361\u7247\u5373\u9009\u4E3A\u53C2\u8003\u56FE"]}),s("span",{children:"\u7D22\u5F15\u6E90\uFF1ARuiC-PoseAtlas"})]})]})}var et={id:"pose-atlas",name:"\u53C2\u8003\u56FE\u9274 (PoseAtlas)",version:"1.1.0",description:"\u5728\u7EBF\u6309\u9700\u6D4F\u89C8\u59FF\u52BF / \u8863\u88C5 / \u4EBA\u50CF\u4E09\u56FE\u9274\uFF08RuiC-PoseAtlas\uFF09\uFF0C\u96F6\u56FE\u7247\u6253\u5305\uFF0C\u53EF\u76F4\u63A5\u8FDE\u7EBF\u4F5C\u53C2\u8003\u56FE",css:me,nodes:[{type:"pose-atlas:ref",title:"\u53C2\u8003\u56FE\u9274",icon:"\u{1F9CD}",description:"\u59FF\u52BF \xD7 \u8863\u88C5 \xD7 \u4EBA\u50CF\u4E09\u56FE\u9274\u53C2\u8003\u8282\u70B9",defaultSize:{width:420,height:520},defaultMetadata:{content:"",browsing:!0},minimapColor:"#14b8a6",hidePanel:!0,resource:t=>{let o=typeof t.metadata?.content=="string"?t.metadata.content.trim():"";return o?{kind:"image",url:o}:null},Content:Fe,toolbar:t=>{let o=!!(typeof t.node.metadata?.content=="string"&&t.node.metadata.content),i=!!t.node.metadata?.browsing||!o;return[{id:"pa-toggle-browse",title:i?"\u8FD4\u56DE\u5DF2\u9009\u53C2\u8003\u56FE":"\u6253\u5F00\u56FE\u9274\u5E93\u66F4\u6362\u53C2\u8003\u56FE",label:i?"\u770B\u56FE":"\u6362\u56FE",icon:i?"\u{1F5BC}":"\u{1F4DA}",active:i,onClick:()=>{o&&t.updateMetadata({browsing:!i})}},...o?[{id:"pa-spawn-image",title:"\u5728\u53F3\u4FA7\u6D3E\u751F\u4E3A\u666E\u901A\u672C\u5730\u56FE\u7247\u8282\u70B9\uFF08\u5378\u8F7D\u63D2\u4EF6\u540E\u4ECD\u4FDD\u7559\uFF09",label:"\u8F6C\u56FE\u7247\u8282\u70B9",icon:"\u2197",onClick:()=>{let a=String(t.node.metadata?.content||"");a&&t.applyOps([{type:"add_node",nodeType:"image",title:t.node.title||"\u53C2\u8003\u56FE",x:t.node.position.x+t.node.width+64,y:t.node.position.y,width:320,height:420,metadata:{content:a,status:"success"}}])}},...t.saveAsset?[{id:"pa-save-asset",title:"\u4FDD\u5B58\u5230 INTX \u8D44\u4EA7\u5E93\uFF0C\u65B9\u4FBF\u8DE8\u9879\u76EE\u590D\u7528\u89D2\u8272/\u59FF\u52BF\u53C2\u8003",label:"\u5B58\u4E3A\u8D44\u4EA7",icon:"\u{1F4BE}",onClick:()=>{let a=String(t.node.metadata?.content||""),g=t.node.metadata?.poseAtlas;if(!a)return;let d=g?.collection?De[g.collection]:"\u53C2\u8003\u56FE";t.saveAsset?.({kind:"image",title:t.node.title||g?.label||"PoseAtlas \u53C2\u8003\u56FE",url:a,tags:["PoseAtlas",d],source:"PoseAtlas"})}}]:[],...(()=>{let a=t.node.metadata?.poseAtlas;return a?.collection!=="pose"||!a.variants||a.variants.length<=1?[]:[{id:"pa-fanout-angles",title:"\u5C06\u5F53\u524D\u59FF\u52BF\u7684 5 \u4E2A\u89C6\u89D2\u4E00\u952E\u5C55\u5F00\u4E3A\u72EC\u7ACB\u56FE\u7247\u8282\u70B9\uFF0C\u65B9\u4FBF\u591A\u89D2\u5EA6\u5206\u955C\u53C2\u8003",label:`\u5C55\u5F00${a.variants.length}\u89C6\u89D2`,icon:"\u{1F9E9}",onClick:()=>{let g=a.variants||[],d=t.node.position.x+t.node.width+64,D=t.node.position.y;t.applyOps(g.map((x,T)=>({type:"add_node",nodeType:"image",title:`${a.label} \xB7 ${J[x.angle]||x.angle}`.slice(0,32),x:d+T*340,y:D,width:300,height:400,metadata:{content:v(S,x.full),status:"success"}})))}}]})()]:[]]}}]};export{et as default};
