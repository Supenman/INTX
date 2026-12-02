function F(){let e=globalThis.InfiniteCanvasRuntime;if(!e)throw new Error("[plugin-sdk] Infinite Canvas \u8FD0\u884C\u65F6\u672A\u5C31\u7EEA:\u8BF7\u5728\u753B\u5E03\u5BBF\u4E3B\u4E2D\u52A0\u8F7D\u672C\u63D2\u4EF6");return e}function h(){return F().React}var $=((...e)=>h().useState(...e)),L=((...e)=>h().useEffect(...e));var J=((...e)=>h().useMemo(...e)),D=((...e)=>h().useCallback(...e)),U=((...e)=>h().useRef(...e));var O="intx-3d-director",Z="/3d-director/index.html?embed=intx",A=null;function T(e){return`${e.activeCamName} \xB7 ${e.fov}\xB0 \xB7 ${e.aspect} \xB7 ${e.characterCount} \u89D2\u8272 / ${e.cameraCount} \u673A\u4F4D`}function B(e){A?.();let t=document.createElement("div");t.className="d3s-modal-backdrop",t.setAttribute("data-canvas-no-zoom","true");let o=document.createElement("div");o.className="d3s-modal-header";let n=document.createElement("div");n.className="d3s-modal-left";let d=document.createElement("span");d.className="d3s-modal-brand",d.textContent=`3D \u5BFC\u6F14\u53F0 \xB7 ${e.title||"\u672A\u547D\u540D\u573A\u666F"}`;let i=document.createElement("span");i.className="d3s-modal-meta",i.textContent="\u6B63\u5728\u542F\u52A8 3D WebGL \u5F15\u64CE\u2026",n.append(d,i);let v=document.createElement("div");v.className="d3s-modal-center";let C=document.createElement("label");C.className="d3s-modal-check";let y=document.createElement("input");y.type="checkbox",y.checked=!0,C.append(y,document.createTextNode("\u9690\u85CF\u767D\u6A21\u7EBF\u6761"));let R=document.createElement("label");R.className="d3s-modal-check";let f=document.createElement("input");f.type="checkbox",f.checked=!1,R.append(f,document.createTextNode("\u7EAF\u7070\u9ECF\u571F\u4EBA\u5076"));let w=document.createElement("select");w.className="d3s-modal-select",w.title="\u5B9A\u683C\u8F93\u51FA\u957F\u8FB9\u5206\u8FA8\u7387";for(let[g,r]of[["1280","1280px (\u6807\u51C6)"],["1536","1536px (\u9AD8\u6E05)"],["1920","1920px (1080p)"]]){let m=document.createElement("option");m.value=g,m.textContent=r,w.appendChild(m)}v.append(C,R,w);let N=document.createElement("div");N.className="d3s-modal-right";let a=document.createElement("button");a.type="button",a.className="d3s-modal-btn",a.textContent="\u4EC5\u4FDD\u5B58\u573A\u666F",a.disabled=!0;let c=document.createElement("button");c.type="button",c.className="d3s-modal-btn d3s-modal-btn-primary",c.textContent="\u5B9A\u683C\u8F93\u51FA\u5230\u753B\u5E03",c.disabled=!0;let u=document.createElement("button");u.type="button",u.className="d3s-modal-btn",u.textContent="\u4FDD\u5B58\u5E76\u5173\u95ED",N.append(a,c,u),o.append(n,v,N);let k=document.createElement("div");k.className="d3s-modal-body";let l=document.createElement("div");l.className="d3s-modal-loading",l.textContent="\u6B63\u5728\u521D\u59CB\u5316 3D \u5BFC\u6F14\u53F0\uFF08\u4EBA\u5076 IK \xB7 \u673A\u4F4D \xB7 \u767D\u6A21\u573A\u666F\uFF09\u2026";let p=document.createElement("iframe");p.className="d3s-modal-iframe",p.src=Z,p.setAttribute("allow","fullscreen"),k.append(l,p),t.append(o,k),document.body.appendChild(t);let S=!1,P=!1,I=null,M=(g,r={})=>{p.contentWindow?.postMessage({channel:O,type:g,...r},"*")},x=()=>{I!==null&&(window.clearTimeout(I),I=null),window.removeEventListener("message",X),window.removeEventListener("keydown",K,!0),t.remove(),A===x&&(A=null),e.onClose?.()},_=()=>{if(!P){if(P=!0,!S){x();return}i.textContent="\u6B63\u5728\u4FDD\u5B58 3D \u573A\u666F\u2026",M("intx:save-scene",{requestId:"close"}),I=window.setTimeout(()=>x(),800)}},K=g=>{g.key==="Escape"&&(g.preventDefault(),g.stopPropagation(),_())},X=g=>{if(g.source!==p.contentWindow)return;let r=g.data;if(!(!r||r.channel!==O||typeof r.type!="string")){if(r.type==="intx:ready"){M("intx:init",{sceneJson:e.sceneJson||null,title:e.title||"3D \u5BFC\u6F14\u53F0",locale:e.locale||navigator.language||"zh-CN",upstreamImageUrl:e.upstreamImageUrl||""});return}if(r.type==="intx:inited"){S=!0,l.remove(),a.disabled=!1,c.disabled=!1;let m=r.summary;m&&(i.textContent=T(m));return}if(r.type==="intx:captured"){c.disabled=!1,a.disabled=!1;let m=typeof r.dataUrl=="string"?r.dataUrl:"",E=r.sceneJson||{},z=r.summary;z&&(i.textContent=`\u5DF2\u5B9A\u683C \xB7 ${T(z)}`),m&&e.onCaptured({dataUrl:m,sceneJson:E,summary:z}),r.requestId==="header-capture"&&x();return}if(r.type==="intx:scene-saved"){a.disabled=!1;let m=r.sceneJson||{},E=r.summary;e.onSceneSaved(m,E),E&&(i.textContent=`\u5DF2\u4FDD\u5B58 \xB7 ${T(E)}`),(P||r.requestId==="close")&&x();return}r.type==="intx:error"&&(a.disabled=!S,c.disabled=!S,i.textContent=`\u9519\u8BEF\uFF1A${String(r.message||"\u672A\u77E5\u9519\u8BEF")}`,P&&x())}};return a.onclick=()=>{S&&(a.disabled=!0,i.textContent="\u6B63\u5728\u4FDD\u5B58\u573A\u666F\u2026",M("intx:save-scene",{requestId:"header-save"}))},c.onclick=()=>{S&&(c.disabled=!0,i.textContent="\u6B63\u5728\u6E32\u67D3\u7EAF\u51C0\u673A\u4F4D\u5E27\u2026",M("intx:capture",{requestId:"header-capture",options:{longSide:Number(w.value)||1280,hideLines:y.checked,charColor:f.checked?"gray":"keep"}}))},u.onclick=()=>_(),window.addEventListener("message",X),window.addEventListener("keydown",K,!0),A=x,x}var H=`/* 3D \u5BFC\u6F14\u53F0\u753B\u5E03\u8282\u70B9\u4E0E\u5168\u5C4F\u5DE5\u4F5C\u53F0\u6837\u5F0F */
.d3s-node {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    border-radius: 10px;
    background: #161618;
    color: #e6e8ee;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    user-select: none;
}

.d3s-empty {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    padding: 18px;
    box-sizing: border-box;
    text-align: center;
    background:
        radial-gradient(circle at 50% 0%, rgba(255, 255, 255, 0.04), transparent 60%),
        linear-gradient(180deg, #1b1b1e 0%, #141416 100%);
}

.d3s-empty-icon {
    width: 44px;
    height: 44px;
    border-radius: 12px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 22px;
    background: rgba(255, 255, 255, 0.06);
    border: 1px solid rgba(255, 255, 255, 0.12);
}

.d3s-empty-title {
    font-size: 14px;
    font-weight: 600;
    color: #f3f5fa;
}

.d3s-empty-sub {
    font-size: 11px;
    line-height: 1.5;
    color: rgba(230, 232, 238, 0.65);
    max-width: 280px;
}

.d3s-pills {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 5px;
    margin-top: 2px;
}

.d3s-pill {
    font-size: 10px;
    padding: 2px 7px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.06);
    border: 1px solid rgba(255, 255, 255, 0.09);
    color: rgba(230, 232, 238, 0.78);
}

.d3s-pill-accent {
    background: rgba(79, 140, 255, 0.15);
    border-color: rgba(79, 140, 255, 0.35);
    color: #9ec0ff;
}

.d3s-cta {
    margin-top: 4px;
    padding: 7px 14px;
    border-radius: 8px;
    border: 1px solid rgba(255, 255, 255, 0.25);
    background: #f4f4f5;
    color: #111113;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    transition: background 0.15s ease, transform 0.12s ease;
}

.d3s-cta:hover {
    background: #ffffff;
}

.d3s-preview-wrap {
    position: relative;
    width: 100%;
    height: 100%;
    background: #0d1016;
}

.d3s-preview-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
}

.d3s-badge-row {
    position: absolute;
    top: 8px;
    left: 8px;
    right: 8px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    pointer-events: none;
}

.d3s-badge {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 8px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 500;
    background: rgba(15, 18, 25, 0.78);
    border: 1px solid rgba(255, 255, 255, 0.12);
    color: #f1f3f8;
    backdrop-filter: blur(8px);
    max-width: 68%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.d3s-hover-bar {
    position: absolute;
    left: 8px;
    right: 8px;
    bottom: 8px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 6px 8px;
    border-radius: 9px;
    background: rgba(15, 18, 25, 0.84);
    border: 1px solid rgba(255, 255, 255, 0.12);
    backdrop-filter: blur(10px);
    opacity: 0;
    transition: opacity 0.16s ease;
}

.d3s-node:hover .d3s-hover-bar,
.d3s-node.is-selected .d3s-hover-bar {
    opacity: 1;
}

.d3s-hover-actions {
    display: flex;
    align-items: center;
    gap: 6px;
}

.d3s-btn {
    padding: 4px 10px;
    border-radius: 6px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    background: rgba(255, 255, 255, 0.08);
    color: #f3f5fa;
    font-size: 11px;
    font-weight: 500;
    cursor: pointer;
    transition: background 0.14s ease;
}

.d3s-btn:hover {
    background: rgba(255, 255, 255, 0.16);
}

.d3s-btn-primary {
    background: #f4f4f5;
    border-color: rgba(255, 255, 255, 0.25);
    color: #111113;
}

.d3s-btn-primary:hover {
    background: #ffffff;
}

/* \u5168\u5C4F\u72EC\u7ACB 3D \u5BFC\u6F14\u53F0\u6A21\u6001\u5C42\uFF08\u6302\u8F7D\u5230 document.body\uFF0C\u9694\u79BB\u753B\u5E03\u53D8\u6362\u4E0E\u6EDA\u8F6E\uFF09 */
.d3s-modal-backdrop {
    position: fixed;
    inset: 0;
    z-index: 9990;
    display: flex;
    flex-direction: column;
    background: #0e1117;
    color: #e6e8ee;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
}

.d3s-modal-header {
    height: 46px;
    flex: 0 0 46px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 0 14px;
    background: #141821;
    border-bottom: 1px solid rgba(255, 255, 255, 0.09);
    box-sizing: border-box;
}

.d3s-modal-left {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
}

.d3s-modal-brand {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    font-weight: 600;
    color: #f5f7fc;
    white-space: nowrap;
}

.d3s-modal-meta {
    font-size: 12px;
    color: rgba(230, 232, 238, 0.65);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.d3s-modal-center {
    display: flex;
    align-items: center;
    gap: 12px;
    font-size: 12px;
    color: rgba(230, 232, 238, 0.8);
}

.d3s-modal-check {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    cursor: pointer;
    user-select: none;
    white-space: nowrap;
}

.d3s-modal-select {
    background: #1c222e;
    color: #e6e8ee;
    border: 1px solid rgba(255, 255, 255, 0.14);
    border-radius: 6px;
    padding: 3px 7px;
    font-size: 12px;
}

.d3s-modal-right {
    display: flex;
    align-items: center;
    gap: 8px;
}

.d3s-modal-btn {
    height: 30px;
    padding: 0 12px;
    border-radius: 7px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    background: rgba(255, 255, 255, 0.06);
    color: #eef1f7;
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
    transition: background 0.14s ease, opacity 0.14s ease;
}

.d3s-modal-btn:hover {
    background: rgba(255, 255, 255, 0.13);
}

.d3s-modal-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
}

.d3s-modal-btn-primary {
    background: #f4f4f5;
    border-color: rgba(255, 255, 255, 0.25);
    color: #111113;
    font-weight: 600;
}

.d3s-modal-btn-primary:hover {
    background: #ffffff;
}

.d3s-modal-body {
    position: relative;
    flex: 1 1 auto;
    min-height: 0;
    background: #0d1016;
}

.d3s-modal-iframe {
    width: 100%;
    height: 100%;
    border: 0;
    display: block;
    background: #0d1016;
}

.d3s-modal-loading {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    background: rgba(13, 16, 22, 0.92);
    color: rgba(230, 232, 238, 0.84);
    font-size: 13px;
    z-index: 2;
}
`;var Q=Symbol.for("infinite-canvas.jsx.fragment");function ee(e,t,o){let n=h(),d=e===Q?n.Fragment:e,i=o===void 0?t:{...t??{},key:o};return n.createElement(d,i)}function s(e,t,o){return ee(e,t,o)}var b=s;var te="3d-director:stage",j="3d-director:open",ne="scene:";function q({size:e=18}){return b("svg",{width:e,height:e,viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:"1.75",strokeLinecap:"round",strokeLinejoin:"round","aria-hidden":"true",children:[s("path",{d:"M20.2 6 3 11l-.9-2.4c-.3-1.1.3-2.2 1.3-2.5l13.5-4c1.1-.3 2.2.3 2.5 1.3Z"}),s("path",{d:"m6.2 5.3 3.1 3.9"}),s("path",{d:"m12.4 3.4 3.1 4"}),s("path",{d:"M3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"})]})}function W(e){let t=e.getUpstream();for(let o of t){let n=o.metadata,d=typeof n?.content=="string"?n.content.trim():"";if(d&&(o.type==="image"||d.startsWith("data:image/")||d.startsWith("blob:")||/^https?:\/\/.+\.(png|jpe?g|webp|gif)(\?.*)?$/i.test(d)))return d}return""}function oe(e,t,o){if(!t||!o||t<=0||o<=0)return Math.round(e*9/16);let n=o/t;return Math.max(200,Math.min(540,Math.round(e*n)))}function G(e,t){let o=e.node,n=`img_3d_${Date.now().toString(36)}_${Math.random().toString(36).slice(2,6)}`,d=Math.round(o.position.x+o.width+96),i=Math.round(o.position.y),v=t?`${t.activeCamName} (${t.fov}\xB0, ${t.aspect})`:"3D \u5BFC\u6F14\u53F0\u6784\u56FE";e.applyOps([{type:"add_node",id:n,nodeType:"image",title:`${o.title||"3D \u5BFC\u6F14\u53F0"} \xB7 \u6E32\u67D3\u51FA\u56FE`,position:{x:d,y:i},width:360,height:240,metadata:{composerContent:`\u4E25\u683C\u9075\u5FAA\u53C2\u8003\u56FE\u7684 3D \u673A\u4F4D\u900F\u89C6\u3001\u4EBA\u7269\u52A8\u4F5C\u4E0E\u7A7A\u95F4\u6784\u56FE\uFF08${v}\uFF09\uFF0C\u6E32\u67D3\u4E3A\u7535\u5F71\u7EA7\u5199\u5B9E\u753B\u9762\uFF0C\u81EA\u7136\u5149\u5F71\u4E0E\u7EC6\u817B\u6750\u8D28\u3002`}},{type:"connect_nodes",fromNodeId:o.id,toNodeId:n},{type:"select_nodes",ids:[n]}])}function ae({ctx:e}){let t=e.node.metadata||{},o=typeof t.content=="string"?t.content:"",n=t.directorSummary,[d,i]=$(!1),[v,C]=$(!1),y=U(null),R=J(()=>W(e),[e]),f=D(async()=>{let a=e.getNode(e.node.id)||e.node,c=a.metadata||{},u=c.directorSceneKey||`${ne}${a.id}`,k=null;try{k=await e.storage.get(u)||c.directorScene||null}catch{k=c.directorScene||null}i(!0),y.current=B({title:a.title||"3D \u5BFC\u6F14\u53F0",sceneJson:k,upstreamImageUrl:W(e),locale:typeof document<"u"?document.documentElement.lang||navigator.language:"zh-CN",onCaptured:l=>{e.storage.set(u,l.sceneJson).catch(()=>{});let p=oe(a.width,l.summary?.width,l.summary?.height);e.updateMetadata({content:l.dataUrl,naturalWidth:l.summary?.width||1280,naturalHeight:l.summary?.height||720,directorSceneKey:u,directorScene:void 0,directorSummary:l.summary,directorUpdatedAt:Date.now(),status:"success"}),Math.abs(p-a.height)>=12&&e.updateNode({height:p})},onSceneSaved:(l,p)=>{e.storage.set(u,l).catch(()=>{}),e.updateMetadata({directorSceneKey:u,directorScene:void 0,directorSummary:p,directorUpdatedAt:Date.now()})},onClose:()=>{i(!1),y.current=null}})},[e]);L(()=>{let a=e.on(j,c=>{c===e.node.id&&f()});return()=>{a(),y.current?.()}},[e,f]);let w=D(a=>{a.stopPropagation(),!(!o||!e.saveAsset)&&(e.saveAsset({kind:"image",title:`${e.node.title||"3D \u5BFC\u6F14\u53F0"}${n?.activeCamName?` \xB7 ${n.activeCamName}`:""}`,url:o,tags:["3D\u5BFC\u6F14\u53F0",n?.aspect||"16:9"],source:"3d-director"}),C(!0),window.setTimeout(()=>C(!1),1800))},[e,o,n]),N=D(a=>{a.stopPropagation(),G(e,n)},[e,n]);return s("div",{className:`d3s-node${e.isSelected?" is-selected":""}`,onDoubleClick:a=>{a.stopPropagation(),f()},children:o?b("div",{className:"d3s-preview-wrap",children:[s("img",{className:"d3s-preview-img",src:o,alt:e.node.title||"3D \u5BFC\u6F14\u53F0\u5B9A\u683C\u5E27",draggable:!1}),b("div",{className:"d3s-badge-row",children:[b("span",{className:"d3s-badge",children:[s(q,{size:12}),s("span",{children:n?`${n.activeCamName} \xB7 ${n.fov}\xB0 \xB7 ${n.aspect}`:"3D \u5BFC\u6F14\u53F0"})]}),n?b("span",{className:"d3s-badge",children:[n.characterCount," \u89D2\u8272 \xB7 ",n.cameraCount," \u673A\u4F4D"]}):null]}),b("div",{className:"d3s-hover-bar",children:[b("div",{className:"d3s-hover-actions",children:[s("button",{type:"button",className:"d3s-btn d3s-btn-primary",onClick:a=>{a.stopPropagation(),f()},children:d?"\u7F16\u8F91\u4E2D\u2026":"\u7EE7\u7EED\u7F16\u8F91"}),s("button",{type:"button",className:"d3s-btn",onClick:N,children:"\u8FDE\u7EBF\u751F\u56FE"})]}),e.saveAsset?s("button",{type:"button",className:"d3s-btn",onClick:w,children:v?"\u5DF2\u5165\u5E93":"\u5B58\u8D44\u4EA7"}):null]})]}):b("div",{className:"d3s-empty",children:[s("div",{className:"d3s-empty-icon",children:s(q,{size:20})}),s("div",{className:"d3s-empty-title",children:"3D \u5BFC\u6F14\u53F0"}),s("div",{className:"d3s-empty-sub",children:"\u5168\u5C4F\u642D\u5EFA 3D \u573A\u666F\u3001\u4EBA\u5076 IK \u6446\u59FF\u4E0E\u591A\u673A\u4F4D\u6784\u56FE\uFF0C\u5B9A\u683C\u8F93\u51FA\u53C2\u8003\u5E27\u5E76\u76F4\u63A5\u8FDE\u7EBF\u4E0B\u6E38\u751F\u56FE/\u751F\u89C6\u9891\u3002"}),b("div",{className:"d3s-pills",children:[s("span",{className:"d3s-pill",children:"\u4EBA\u5076 IK \u6446\u59FF"}),s("span",{className:"d3s-pill",children:"\u591A\u673A\u4F4D / \u65F6\u95F4\u8F74"}),s("span",{className:"d3s-pill",children:"\u767D\u6A21\u9053\u5177\u5E93"}),R?s("span",{className:"d3s-pill d3s-pill-accent",children:"\u5DF2\u63A5\u5165\u4E0A\u6E38\u53C2\u8003\u56FE"}):null]}),s("button",{type:"button",className:"d3s-cta",onClick:a=>{a.stopPropagation(),f()},children:d?"\u5BFC\u6F14\u53F0\u5DF2\u6253\u5F00\u2026":"\u6253\u5F00 3D \u5BFC\u6F14\u53F0"})]})})}var ke={id:"3d-director",name:"3D \u5BFC\u6F14\u53F0 (3DStudio)",version:"1.0.0",description:"\u57FA\u4E8E\u5F00\u6E90 3DStudio \u7684\u4E09\u7EF4\u5206\u955C\u4E0E\u4EBA\u5076\u6446\u59FF\u5BFC\u6F14\u53F0\uFF1A\u5168\u5C4F WebGL \u7F16\u8F91\u3001\u673A\u4F4D\u5B9A\u683C\u8F93\u51FA\u3001\u76F4\u63A5\u8FDE\u7EBF\u4E0B\u6E38\u751F\u56FE/\u751F\u89C6\u9891",css:H,nodes:[{type:te,title:"3D \u5BFC\u6F14\u53F0",icon:"clapperboard",description:"\u4E09\u7EF4\u4EBA\u5076\u6446\u59FF\u3001\u591A\u673A\u4F4D\u8FD0\u955C\u4E0E\u767D\u6A21\u573A\u666F\u5BFC\u6F14\u53F0\uFF0C\u5B9A\u683C\u5E27\u53EF\u76F4\u63A5\u8FDE\u7EBF\u4E0B\u6E38\u751F\u56FE/\u751F\u89C6\u9891",defaultSize:{width:420,height:260},defaultMetadata:{status:"idle"},minimapColor:"#52525b",showInCreateMenu:!0,hasSourceHandle:!0,hidePanel:!0,keepAspectRatio:e=>!!e.metadata?.content,resource:e=>{let t=typeof e.metadata?.content=="string"?e.metadata.content:"";return t?{kind:"image",url:t}:null},Content:ae,onDoubleClick:e=>(e.emit(j,e.node.id),!0),toolbar:e=>{let t=e.node.metadata||{},o=typeof t.content=="string"&&t.content.length>0,n=[{id:"open-studio",title:"\u6253\u5F00\u5168\u5C4F 3D \u5BFC\u6F14\u53F0\u7F16\u8F91\u5668",label:o?"\u7F16\u8F91\u573A\u666F":"\u6253\u5F00\u5BFC\u6F14\u53F0",icon:"clapperboard",onClick:()=>e.emit(j,e.node.id)}];return o&&(n.push({id:"spawn-image",title:"\u5728\u53F3\u4FA7\u521B\u5EFA\u5DF2\u8FDE\u7EBF\u7684\u4E0B\u6E38\u751F\u56FE\u8282\u70B9",label:"\u8FDE\u7EBF\u751F\u56FE",icon:"sparkles",onClick:()=>G(e,t.directorSummary)}),e.saveAsset&&n.push({id:"save-asset",title:"\u5C06\u5F53\u524D\u5B9A\u683C\u5E27\u4FDD\u5B58\u5230\u4E2A\u4EBA\u8D44\u4EA7\u5E93",label:"\u5B58\u5165\u8D44\u4EA7\u5E93",icon:"folder-plus",onClick:()=>{e.saveAsset?.({kind:"image",title:`${e.node.title||"3D \u5BFC\u6F14\u53F0"}${t.directorSummary?.activeCamName?` \xB7 ${t.directorSummary.activeCamName}`:""}`,url:t.content,tags:["3D\u5BFC\u6F14\u53F0",t.directorSummary?.aspect||"16:9"],source:"3d-director"})}})),n}}]};export{ke as default};
