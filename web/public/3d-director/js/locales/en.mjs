// UI-only translations. Canonical scene data, model IDs and API credentials stay unchanged.
const pairs = `
3D导演台|3D Director Studio
界面语言|Interface language
访问开发者网站|Developer website
在默认浏览器中打开 https://www.goodhub.ai/|Open https://www.goodhub.ai/ in your default browser
无法打开开发者网站：|Could not open the developer website: 
新建|New
新建项目|New project
项目|Project
项目名称|Project name
我的分镜|My storyboard
未命名项目|Untitled project
点击重命名|Click to rename
重命名项目|Rename project
保存项目|Save project
项目列表|Projects
打开项目文件夹|Open projects folder
还没有保存的项目|No saved projects yet
当前项目有未保存的修改，确定新建项目吗？|This project has unsaved changes. Create a new project?
当前项目有未保存的修改，仍要打开吗？|This project has unsaved changes. Open another project?
不保存，新建|Discard and create
不保存，打开|Discard and open
导演视角|Director view
机位视角|Camera view
Tab 切换|Tab to switch views
撤销 (Ctrl+Z)|Undo (Ctrl+Z)
重做 (Ctrl+Shift+Z)|Redo (Ctrl+Shift+Z)
AI 导演|AI Director
导入场景图|Import scene
导入一张场景图，自动生成白模|Import an image to generate a blockout
截图|Screenshot
当前机位 PNG|Current camera as PNG
导出视频|Export video
导出 MP4|Export MP4
保存|Save
取消|Cancel
关闭|Close
确定|OK
确认|Confirm
应用|Apply
输入|Input
删除|Delete
复制|Copy
已复制|Copied
刷新|Refresh
重命名|Rename
新名称|New name
启用|Enable
禁用|Disable
全选|Select all
选择…|Choose…
打开文件夹|Open folder
打开所在文件夹|Show in folder
读取失败:|Read failed:
打开失败：|Could not open: 
保存失败：|Could not save: 
添加失败：|Could not add: 
导出失败：|Export failed: 
生成失败：|Generation failed: 
启动失败：|Startup failed: 
移动 (1)|Move (1)
旋转 (2)|Rotate (2)
缩放 (3)|Scale (3)
姿势 (4)：单击关节 = 旋转环 · 拖动关节 = IK 联动|Pose (4): click a joint for rotation rings; drag for IK
添加人偶 (P：放在视线前方的地面)|Add character (P: on the ground ahead)
在当前视角放置摄像机 (C)|Place camera at this view (C)
添加盒体|Add box
添加圆柱|Add cylinder
白模资产库|Blockout assets
白模资产库：房屋、街道、桥、台阶、车辆、树木、家具…（放在视线前方地面）|Blockout assets: buildings, roads, bridges, stairs, vehicles, trees and furniture
画线轨道：选中角色/摄像机后，在地面上按住拖动画出运动路线|Draw a motion path for the selected character or camera
逐点轨道：选中角色/摄像机后逐点单击，双击或 Enter 完成（摄像机可用 H/V/斜向 控制高度）|Add path points for a character or camera; double-click or Enter to finish
轨道管理：查看 / 批量删除运动轨道|Manage and batch-delete motion paths
步行 / 飞行模式切换（步行锁定眼高并带碰撞）|Switch walking/flying; walking locks eye height and enables collision
聚焦所选 / 全景 (F)|Focus selection / fit scene (F)
网格 (G)|Grid (G)
小地图|Minimap
机位预览小窗|Camera preview
角色|Characters
摄像机|Cameras
添加角色|Add character
双击重命名|Double-click to rename
隐藏|Hide
显示|Show
解锁|Unlock
锁定|Lock
当前机位|Active camera
设为当前机位|Set active camera
显示/隐藏|Show/hide
白模场景|Blockout scene
白模|Blockout
混合系数|Blend weight
缺失动作|Missing animation
原地|In place
原地：去除水平位移，保持在原位置播放|Remove horizontal movement and play in place
裁剪 / 变速|Trim / speed
保存到动作库|Save to animation library
删除片段|Delete clip
角色名称|Character name
重命名角色|Rename character
机位名称|Camera name
重命名机位|Rename camera
入点(秒)|In point (s)
出点(秒)|Out point (s)
播放速度|Playback speed
保存到动作库的名称（建议英文）|Library animation name (English recommended)
保存动作|Save animation
分类|Category
或输入新分类名|Or enter a new category
选择分类|Choose category
属性|Properties
姿势|Pose
手指|Fingers
动作|Animation
位置 (m)|Position (m)
旋转 (°)|Rotation (degrees)
缩放|Scale
名称|Name
颜色|Color
复制角色|Duplicate character
按行列批量复制当前角色（群演 / 队列），可连同动作与运动轨道一起复制|Duplicate in rows and columns, optionally with animations and paths
阵列复制（群演）|Crowd array
移到视野中心|Move to view center
面向视角|Face the view
删除角色|Delete character
停用该片段|Disable this clip
怎么摆姿势|How to pose
单击|Click
拖动|Drag
视角|View
红圈|red ring
绿圈|green ring
蓝圈|blue ring
紫色髋部|purple hip control
IK 链长（拖手脚时一起联动的骨骼数）|IK chain length (bones affected when dragging hands/feet)
只动前臂 / 小腿|Forearm / lower leg only
上臂 + 前臂（推荐）|Upper arm + forearm (recommended)
连肩膀一起|Include shoulder
连胸腔一起|Include chest
肘、膝防反折（只朝自然方向弯曲）|Constrain elbows and knees to natural bends
拖髋部时双脚保持贴地|Keep feet grounded when moving hips
在视口顶部显示操作提示|Show posing tips above the viewport
姿势预设|Pose presets
镜像|Mirror
重置 (T)|Reset (T-pose)
存为姿势|Save pose
选择骨骼（也可在视口中点关节球 / 身体部位）|Select a bone (or click a joint/body part in the viewport)
髋部位置 (m)|Hip position (m)
姿势库|Pose library
还没有保存的姿势|No saved poses yet
姿势名称|Pose name
我的姿势|My pose
保存姿势|Save pose
姿势已保存|Pose saved
手势|Hand gesture
双手伸直|Straighten both hands
输入动作名称(英文)|Enter animation name (English)
动作片段|Animation clip
先在左侧或时间轴选中一个动作片段|Select an animation clip in the sidebar or timeline first
导入动作|Import animation
导出动作库|Export animation library
搜索动作|Search animations
点击添加到时间轴；右键更多|Click to add to timeline; right-click for more
移动到分类…|Move to category…
目标分类|Target category
动作库为空|Animation library is empty
点击“导入动作”导入 Mixamo FBX / GLB|Click Import animation to import Mixamo FBX / GLB
导入动作 (Mixamo FBX / GLB / JSON 动作库)|Import animation (Mixamo FBX / GLB / JSON library)
动作文件|Animation files
保存到分类|Save to category
开始导入|Import
正在处理…|Processing…
动作库|Animation library
动作库已导出|Animation library exported
内置动作|Built-in animations
未分类|Uncategorized
自定义|Custom
导入|Imported
跟拍/构图|Tracking / framing
运镜/轨道|Movement / paths
旋转 (°) 俯仰/偏航/翻滚|Rotation (degrees): pitch / yaw / roll
视场角 FOV (°)|Field of view (degrees)
等效焦距 (mm)|Equivalent focal length (mm)
对齐到当前视角|Align to current view
没有可对准的角色|No character to aim at
对准角色|Aim at character
删除机位|Delete camera
定点跟拍|Locked tracking
平移跟随|Translation follow
转镜头对准|Aim at target
自动关键帧（移动机位时自动记录）|Auto keyframe camera movement
关键帧|Keyframes
用当前机位更新此关键帧|Update this keyframe from the current camera
运镜预设（从当前机位出发，生成关键帧）|Camera motion presets (generate keyframes from this view)
时长 (秒)|Duration (s)
清除全部关键帧|Clear all keyframes
机位运动轨道（画线 / 逐点）|Camera motion path (draw / points)
运动轨道（画线 / 逐点）|Motion path (draw / points)
重画（画线）|Redraw freehand
画线轨道|Draw path
重画（逐点）|Redraw point by point
逐点轨道|Point path
开始(秒)|Start (s)
结束(秒)|End (s)
按速度计算时长（保持开始时间）|Compute duration from speed (keep start time)
速度曲线|Speed curve
机位朝向|Camera orientation
保持机位朝向（可配合关键帧 / 跟拍）|Keep orientation (with keyframes / tracking)
沿轨道前进方向（第一人称推进）|Face along path (first-person movement)
面向前进方向|Face direction of travel
步伐同步（防滑步）|Synchronize footsteps (prevent sliding)
行走|Walking
添加沿轨道行走动作|Add walking animation along path
删除轨道|Delete path
轨道管理|Manage paths
直接在视口拖动白色控制点即可修改轨道|Drag white control points in the viewport to edit the path
（Shift+拖动 = 升降）|(Shift+drag = change height)
行数|Rows
列数|Columns
列间距(m)|Column spacing (m)
行间距(m)|Row spacing (m)
连同动作片段与运动轨道一起复制（队列行进）|Include animation clips and paths
动作起点随机错开 (秒)|Random start offset (s)
生成阵列|Create array
跟拍（定点跟拍 / 平移跟随 / 只转镜头）|Tracking (locked / translation / aim only)
跟拍目标|Tracking target
不跟拍|No tracking
跟拍方式|Tracking mode
定点跟拍（锁定相对位置，随人物转身）|Locked relative position (rotate with character)
平移跟随（方向不变）|Follow translation (fixed orientation)
只转镜头（机位不动）|Aim only (fixed position)
转向平滑 (秒)  人物转身时机位绕行的柔和程度|Turn smoothing (s)
镜头额外对准某个部位（一般不需要）|Additionally aim at a body part (usually unnecessary)
对准部位|Aim anchor
头部|Head
胸口|Chest
腰部|Waist
脚下|Feet
全身中心|Body center
已按当前机位重新锁定相对位置|Relative camera position locked again
按当前机位重新锁定|Relock from current camera
头部（近景 / 特写）|Head (close-up)
胸口（中景）|Chest (medium shot)
腰部（全身）|Waist (full shot)
脚下（跟脚步）|Feet (foot tracking)
镜头始终对准目标|Always aim at the target
场景中还没有角色。|No characters in the scene yet.
套用后设为“定点跟拍”（人物走动、转身时机位保持这个景别）|Lock tracking after applying (preserve framing as the character moves)
定点跟拍机位|Locked tracking camera
景别|Shot framing
新建定点跟拍机位|Create locked tracking camera
定点|Locked
平移|Translation
转镜头|Aim
圆柱|Cylinder
贴合体块|Contour block
盒体|Box
墙|Wall
地面|Floor
天花板|Ceiling
物体|Object
绕 Y 旋转 (°)|Y rotation (degrees)
尺寸 (m)|Dimensions (m)
半径|Radius
高度|Height
落到地面|Drop to ground
取消选择|Deselect
场景 / 项目|Scene / project
白模场景（场景图 → 白模）|Scene image to blockout
画面|Output
画幅比例|Aspect ratio
导出宽度 (长边)|Export size (long edge)
背景色|Background color
显示网格 (G)|Show grid (G)
阴影|Shadows
漫游 / 视角|Navigation / view
移动模式|Movement mode
自由飞行|Free flight
步行（锁定眼高）|Walk (fixed eye height)
基础速度 (m/s)|Base speed (m/s)
冲刺倍率 (Shift)|Sprint multiplier (Shift)
加速度（按住越久越快）|Acceleration while moving
步行眼高 (m)|Walking eye height (m)
慢走|Slow walk
步行|Walk
快走|Fast walk
小跑|Jog
跑步|Run
车速|Driving speed
航拍|Aerial
匀速|Constant speed
起步/停步缓冲|Ease start / stop
渐快|Accelerate
渐慢|Decelerate
平滑|Smooth
线性|Linear
曲线匀速|Constant along curve
渐入|Ease in
渐出|Ease out
保持|Hold
H 水平落点|H: horizontal point
V 纵向升降|V: vertical movement
/ 斜向飞行|/: diagonal flight
绘制高度（米）|Drawing height (m)
在“绘制高度”的水平面上落点|Place points on the drawing-height plane
在上一点的正上/正下方取点（升降）|Place directly above/below the previous point
水平位置跟随鼠标，高度随鼠标上下移动（爬升/俯冲）|Mouse controls horizontal position and climb/dive height
撤销点|Undo point
取消 Esc|Cancel (Esc)
画线|Freehand
逐点|Point by point
（已延长总时长）|(project duration extended)
已删除运动轨道（对象与其它动作保留）|Motion path deleted; object and other animations retained
机位轨道|Camera paths
人物轨道|Character paths
选中该对象|Select this object
轨道管理 · 画线与逐点轨道|Path manager: freehand and point paths
删除已选轨道|Delete selected paths
先勾选要删除的轨道|Select paths to delete first
机位预览|Camera preview
选择预览的摄像机|Choose preview camera
缩小|Zoom out
放大|Zoom in
隐藏预览|Hide preview
自动|Auto
已取消本次拖动|Drag cancelled
拖动：移动骨盆|Drag: move hips
单击：旋转环|Click: rotation rings
已停用该动作片段（时间轴上右键可重新启用）|Clip disabled (right-click in the timeline to enable)
IK 链长|IK chain length
T 字|T-pose
A 字|A-pose
叉腰|Hands on hips
抱胸|Arms crossed
双手举起|Hands up
奔跑|Running
坐姿|Sitting
蹲姿|Crouching
格斗架势|Fighting stance
挥手|Wave
思考|Thinking
敬礼|Salute
双手合十|Palms together
伸手指向|Point forward
张开|Open
握拳|Fist
指点|Point
比耶|Peace sign
竖拇指|Thumbs up
抓握|Grip
建筑|Buildings
独栋房屋|House
公寓楼|Apartment building
临街商铺|Storefront
仓库厂房|Warehouse
亭阁 / 门楼|Pavilion / gatehouse
柱廊神庙|Columned temple
拱门|Archway
墙体|Wall segment
塔楼|Tower
道路|Roads
直线街道|Straight street
十字路口|Intersection
人行道|Sidewalk
拱桥|Arch bridge
台阶楼梯|Stairs
隧道入口|Tunnel entrance
道路护栏|Road barrier
平台 / 舞台|Platform / stage
家具|Furniture
桌子|Table
椅子|Chair
沙发|Sofa
床|Bed
柜体|Cabinet
办公桌|Desk
门框|Door frame
城市|City
路灯|Streetlight
围栏|Fence
树木|Tree
灌木|Shrub
长椅|Bench
轿车|Car
公交车|Bus
水车|Water truck
方块|Cube
球体|Sphere
圆锥|Cone
斜坡|Ramp
常用|Common
正面中景|Front medium
正面近景|Front close
正面特写|Front close-up
正面全景|Front wide
背面中景|Rear medium
背面近景|Rear close
背面远景|Rear wide
左侧中景|Left medium
右侧中景|Right medium
左前 45°|Front-left 45 degrees
右前 45°|Front-right 45 degrees
侧面跟拍|Side tracking
全身|Full body
正面全身|Front full body
背面全身|Rear full body
左侧全身|Left full body
右侧全身|Right full body
左后 45°|Rear-left 45 degrees
右后 45°|Rear-right 45 degrees
俯仰 / 特殊|Angles / special
45° 俯拍|45-degree high angle
垂直鸟瞰|Top-down
低角度仰拍|Low angle
低机位广角|Low wide angle
左侧过肩|Left over-shoulder
右侧过肩|Right over-shoulder
荷兰角|Dutch angle
播放/暂停 (空格)|Play/pause (Space)
停止并回到起点|Stop and return to start
总时长(秒)|Total duration (s)
添加摄像机 (C 在当前视角放置)|Add camera (C: current view)
为所选摄像机在当前时间打关键帧 (K)|Keyframe selected camera at playhead (K)
在播放头处添加镜头切换|Add camera cut at playhead
在播放头处拆分所选动作片段|Split selected clip at playhead
删除所选 (Del)|Delete selection (Del)
播放|Play
循环|Loop
时长|Duration
适应窗口|Fit view
镜头切换|Camera cuts
删除此镜头切换|Delete this camera cut
删除关键帧|Delete keyframe
插值:|Interpolation:
步行 1.35 m/s|Walk 1.35 m/s
快走 1.8 m/s|Fast walk 1.8 m/s
跑步 3.6 m/s|Run 3.6 m/s
计算时长|Compute duration
速度：|Speed: 
在播放头处拆分|Split at playhead
复制片段|Duplicate clip
取消原地|Disable in-place
设为原地(去除位移)|Play in place (remove translation)
取消循环|Disable looping
循环播放（拖右边缘延长）|Loop (drag the right edge to extend)
播放头需要位于片段内部|Move the playhead inside the clip
先选中一个动作片段|Select an animation clip first
拖动调整大小|Drag to resize
拖动标题栏移动面板 · 双击恢复默认位置|Drag title to move; double-click to reset position
经典白模|Classic blockout
纯白线稿|White line art
深色蓝图|Dark blueprint
选择场景图（照片 / 效果图 / 截图）|Choose scene image (photo / render / screenshot)
图片|Images
场景类型（自动判断不准时请手动选择）|Scene type (override auto detection if needed)
自动判断|Auto detect
室内（房间 / 走廊）|Indoor (room / corridor)
室外（街道 / 建筑 / 园区）|Outdoor (street / building / campus)
白模风格|Blockout style
贴合轮廓（细节）：分层更多、保留更多小物体|Contour detail: more layers and small objects
简洁盒体（旧算法）|Simple boxes (legacy)
精细度|Detail level
粗略（更快更整洁）|Coarse (faster and cleaner)
标准|Standard
精细（更慢，细节更多）|Fine (slower, more detail)
保留原图（用于机位视角叠加对照）|Keep source image for camera overlay
导入场景图 → 生成白模|Import scene image → generate blockout
生成白模|Generate blockout
准备中…|Preparing…
正在生成白模|Generating blockout
室外|Outdoor
室内|Indoor
读取像素…|Reading pixels…
重建空间结构（地面 / 墙面 / 物体）…|Reconstructing floor, walls and objects…
生成模型…|Generating model…
保存原图失败|Could not save the source image
原图机位|Source-image camera
原图读取失败|Could not read the source image
没有原图机位|No source-image camera
glTF 二进制|glTF binary
已导出白模 GLB|Blockout GLB exported
导入新场景图|Import another scene image
在前方地面添加一个盒体|Add a box on the ground ahead
房屋、街道、桥、台阶、车辆、树木、家具…|Buildings, roads, bridges, stairs, vehicles, trees, furniture…
导出 GLB|Export GLB
简洁盒体|Simple boxes
贴合轮廓|Contour detail
引导视频|Guidance video
站到原图机位|Go to source-image camera
俯瞰全景|Bird's-eye view
清除白模|Clear blockout
移除悬空的小碎块|Remove small floating fragments
整理碎块|Clean fragments
显示体块（盒体/圆柱）|Show blockout objects (boxes/cylinders)
显示深度起伏壳（贴合照片的原始形状）|Show depth shell matching the source photo
显示原图线条（地面/天花板/体块上的细节线）|Show source-image detail lines
漫游碰撞（步行模式下不穿墙/物体）|Walking collision with walls and objects
在“原图机位”视角叠加原照片|Overlay the source photo in its camera view
原图叠加透明度|Source-image overlay opacity
样式|Style
线条颜色|Line color
线条粗细 (px)|Line width (px)
体块颜色|Object color
墙面颜色|Wall color
地面颜色|Floor color
飞行|Fly
适应场景|Fit scene
隐藏小地图|Hide minimap
在此放置摄像机|Place camera here
在此放置人偶|Place character here
跳到这里（视角移动）|Move view here
请选择搜索内容|Enter search text
请输入搜索内容|Search
髋部|Hips
腰|Waist
脊柱|Spine
胸|Chest
颈|Neck
头|Head
左肩|Left shoulder
右肩|Right shoulder
左上臂|Left upper arm
右上臂|Right upper arm
左前臂|Left forearm
右前臂|Right forearm
左手|Left hand
右手|Right hand
左大腿|Left thigh
右大腿|Right thigh
左小腿|Left lower leg
右小腿|Right lower leg
左脚|Left foot
右脚|Right foot
左脚趾|Left toes
右脚趾|Right toes
躯干|Torso
头颈|Head / neck
左臂|Left arm
右臂|Right arm
左腿|Left leg
右腿|Right leg
拇指|Thumb
食指|Index finger
中指|Middle finger
无名指|Ring finger
小指|Little finger
局部|Local
自然|Natural
扩展|Extended
全链|Full chain
站立|Idle
直拳|Straight punch
前踢|Front kick
侧踢|Side kick
飞踢|Flying kick
受击|Hit reaction
后仰倒地|Fall backward
前扑倒地|Fall forward
起身|Get up
跨越跳|Vault jump
蹲下|Crouch
推开|Push
推近|Dolly in
拉远|Dolly out
左移|Truck left
右移|Truck right
升起|Pedestal up
降下|Pedestal down
左摇|Pan left
右摇|Pan right
变焦推|Zoom in
变焦拉|Zoom out
环绕|Orbit
基础|Basic
上摇|Tilt up
下摇|Tilt down
左滚转|Roll left
右滚转|Roll right
环绕 / 视差|Orbit / parallax
左环绕|Orbit left
右环绕|Orbit right
360° 环绕|360-degree orbit
左视差|Parallax left
右视差|Parallax right
低机位推进揭示|Low dolly reveal
机械臂|Crane
左弧线|Arc left
右弧线|Arc right
俯冲推进|Diving dolly
掠升拉远|Rise and pull back
无人机|Drone
渐远升空|Rise and recede
火箭升空|Rocket rise
左螺旋|Spiral left
右螺旋|Spiral right
回旋|Boomerang
越顶揭示|Overhead reveal
质感|Texture
手持微动|Subtle handheld
模型设置|Model settings
选择或输入模型名|Choose or enter a model ID
列表里没有，保存时会直接使用你输入的名称|Not listed? The entered model ID will be used when saved.
显示全部模型|Show all models
快速|Fast
精细|Detailed
新对话（清空对话记录，不影响场景）|New chat (clear messages, keep the scene)
生成|Generate
停止|Stop
Enter 发送 · Shift+Enter 换行|Enter to send · Shift+Enter for a new line
未选模型|No model selected
读取设置失败|Could not read settings
正在读取设置…|Reading settings…
未配置|Not configured
用一句话描述镜头|Describe your shot in a sentence
正在连接模型…|Connecting to model…
模型原始输出|Raw model output
重试|Retry
已停止|Stopped
已撤销|Undone
撤销本次|Undo this turn
（没有说明）|(No description)
对应：|Mapped: 
假设|Assumptions
已执行|Applied changes
脚本|Script
撤销这次 AI 生成的全部改动|Undo all changes from this AI turn
之后场景又有修改，请用 Ctrl+Z 逐步撤销|The scene changed afterward; use Ctrl+Z to undo step by step
已撤销这次 AI 生成的改动|AI changes undone
导演脚本（模型输出）|Director script (model output)
请先配置模型（厂商、API Key、模型）|Configure a provider, API key and model first
正在请求|Requesting
正在布置场景…|Applying scene changes…
读取 AI 设置失败：|Could not read AI settings: 
自动（按厂商）|Auto (provider default)
json_schema（严格格式）|json_schema (strict format)
只写在提示词里|Prompt only
本地接口一般不需要 Key|Local endpoints usually do not require a key
粘贴 API Key|Paste API key
已保存的 Key 无法在这台电脑上解密，请重新填写|The saved key cannot be decrypted on this computer; enter it again
一般不需要填写|Usually not needed
注册 / 开通|Sign up / subscribe
获取 API Key|Get API key
找到了 llama-server，但 models 里没有 GGUF 模型|llama-server found, but no GGUF model in models
这个目录里没有 runtime/llama-server|runtime/llama-server was not found in this folder
本地模型目录（含 runtime/llama-server.exe 和 models）|Local model folder (runtime/llama-server.exe and models)
模型厂商|Provider
模型|Model
正在拉取…|Fetching…
拉取失败：|Fetch failed: 
拉取模型列表|Fetch models
高级|Advanced
结构化输出方式|Structured output
AI 导演 · 模型设置|AI Director · Model settings
测试连接|Test connection
正在测试…|Testing…
测试失败：|Test failed: 
保存并使用|Save and use
国内 Coding Plan|China coding subscriptions
国内按量|China pay-as-you-go
国际|International
本地|Local / custom
智谱 GLM Coding Plan|Zhipu GLM Coding Plan
小米 MiMo（按量 / Token Plan）|Xiaomi MiMo (usage / Token Plan)
智谱 GLM（按量）|Zhipu GLM (pay-as-you-go)
Kimi 开放平台（按量）|Kimi (pay-as-you-go)
通义千问（百炼）|Qwen (Alibaba Cloud)
火山方舟（豆包）|Volcengine Ark (Doubao)
MiniMax 开放平台|MiniMax
腾讯混元|Tencent Hunyuan
硅基流动 SiliconFlow|SiliconFlow
本机 llama.cpp（GGUF）|Local llama.cpp (GGUF)
自定义 OpenAI 兼容接口|Custom OpenAI-compatible endpoint
自定义 Anthropic 兼容接口|Custom Anthropic-compatible endpoint
室内（米制深度）|Indoor (metric depth)
室外（米制深度）|Outdoor (metric depth)
通用（相对深度）|General (relative depth)
加载深度模型…|Loading depth model…
初始化推理引擎…|Initializing inference engine…
推理后端失败|Inference backend failed
推理引擎初始化失败|Could not initialize inference engine
导出 MP4 视频|Export MP4 video
分辨率（长边）|Resolution (long edge)
帧率|Frame rate
画质|Quality
标准（文件小）|Standard (smaller file)
高|High
极高|Very high
人偶颜色|Character colors
保持各角色颜色（与机位预览一致，多人时便于区分）|Keep character colors (match camera preview)
统一浅灰（纯黏土，避免颜色影响生成的服装）|Uniform light gray (clay render)
编码方式|Encoding
自动（H.264 → VP9）|Auto (H.264 → VP9)
使用 ffmpeg（bin/ffmpeg.exe，兼容性最好）|Use ffmpeg (bin/ffmpeg.exe, widest compatibility)
开始导出|Export
准备编码器…|Preparing encoder…
正在导出视频|Exporting video
导出期间请勿切换窗口或操作场景。|Keep this window active and avoid editing the scene during export.
取消导出|Cancel export
已取消|Cancelled
正在写入文件…|Writing file…
导出完成|Export complete
已取消导出|Export cancelled
当前环境不支持 WebCodecs 视频编码|WebCodecs video encoding is not supported in this environment
编码器错误：|Encoder error: 
没有摄像机|No camera
请先添加摄像机|Add a camera first
文件内没有动画|No animations found in the file
不支持的格式:|Unsupported format:
· 当前|· Current
· 定点跟拍|· Locked tracking
· 双脚保持贴地|· Keep feet grounded
· 循环|· Loop
· 沿轨道|· Along path
· 沿轨道自动行走（步伐随位移同步）|· Automatic path walking (footstep synchronization)
· 已自动修复格式|· Format repaired automatically
· 原地|· In place
/ 方向键 移动 ·|/ arrow keys: move ·
↳ 机位轨道|↳ Camera path
↳ 运动轨道|↳ Motion path
×冲刺|× sprint
播放 ·|Play ·
冲刺|Sprint
副本|Copy
聚焦 ·|Focus ·
摄像机打关键帧 ·|Keyframe camera ·
缩放 ·|Scale ·
下降/上升 ·|Descend/ascend ·
旋转|Rotate
移动|Move
在此放置摄像机 ·|Place camera here ·
在当前视角放置摄像机；在白模场景里用|to place a camera at this view; in a blockout, use
在前方地面放置人偶|Place character ahead
在视线前方放置人偶。|to place a character ahead.
逐帧|Step frames
姿势 ·|Pose ·
走到想要的位置再放置。|to move to a position before placing it.
，失败|; failed
；Alt+单击 删除控制点；移动对象时整条轨道一起平移；时间轴上拖动轨道条可调整起止时间。|; Alt+click to delete a point. Moving the object also moves its path. Drag the timeline path bar to adjust its timing.
（请确认 models/depth 目录完整）|(check that models/depth is complete)
[AI 导演]|[AI Director]
按|Press
白色人物走到箱子旁挥手，再快走回原地转身，然后切到2号机拍正面近景|Have the white character walk to a box and wave, walk quickly back and turn, then cut to camera 2 for a front close shot.
白色人物走到一个沙包旁，跳跃跨过沙包并腾空飞起一脚踢向对面的红色人物，切镜到2号相机拍红色人物倒地的特写|Have the white character walk to a sandbag, jump over it and flying-kick the red character, then cut to camera 2 for a close-up of the red character falling.
红色人物从白色人物身后 6 米跑过来，然后将白色人物踢倒在地，用定点跟拍|Have the red character run from 6 meters behind the white character and kick them down. Use locked tracking.
本地模型目录（包含 runtime 和 models）|Local model folder (contains runtime and models)
本机不支持 H.264/VP9 硬件或软件编码。请把 ffmpeg.exe 放入软件目录的 bin 文件夹后重试。|H.264/VP9 encoding is unavailable. Put ffmpeg.exe in the app's bin folder and try again.
程序化白模，真实米制尺寸；放在视线前方的地面上、正面朝向当前视角。放置后可像其它体块一样移动 / 旋转 / 缩放、复制，并参与步行碰撞与小地图。|Procedural assets at real-world scale, placed on the ground ahead facing the current view. Move, rotate, scale or duplicate them. They participate in walking collision and the minimap.
单击地面添加控制点（自动贴合地形）；双击或 Enter 完成 · Backspace 撤销上一点 · Esc 取消|Click the ground to add terrain-following points. Double-click or Enter to finish; Backspace to undo a point; Esc to cancel.
单击关节 / 身体：出旋转环（红X 绿Y 蓝Z 黄=视线）· 按住关节拖：IK 联动 · 拖空白：转视角|Click a joint/body for rotation rings (red X, green Y, blue Z, yellow view axis). Drag a joint for IK; drag empty space to orbit.
单击添加控制点（左键拖动仍可旋转视角）；双击或 Enter 完成 · Backspace 撤销上一点 · Esc 取消|Click to add points; drag to orbit. Double-click or Enter to finish; Backspace to undo a point; Esc to cancel.
当前场景没有运动轨道。选中角色或摄像机后，用工具栏的“画线轨道 / 逐点轨道”绘制。|No motion paths yet. Select a character or camera, then use Draw path or Point path in the toolbar.
导入一张场景图（室内/室外照片、效果图、截图均可），自动生成带轮廓线的白模，然后用 W A S D 在其中行走，随处放置摄像机和人偶。|Import an indoor/outdoor photo, render or screenshot to generate an outlined blockout. Walk through it with W A S D and place cameras and characters.
叠加原图细节线（画框、门窗、地砖、路面标线等；更像原图，但做 AI 参考视频时一般不需要）|Overlay source-image detail lines (frames, windows, tiles, road markings); usually unnecessary for AI reference video
该机位有运动轨道：位置由轨道决定，运镜预设只影响朝向/焦距|This camera has a path: the path controls position; motion presets affect only orientation/focal length
该角色已锁定，先在左侧列表中解锁再摆姿势|This character is locked. Unlock it in the sidebar before posing.
关节球 → IK 联动：把手 / 脚拖到哪里，手臂、腿自动弯曲；拖|joint for IK: drag a hand/foot to bend the limb; drag the
关节球或身体部位 → 选中骨骼，出现彩色旋转环：拖|a joint or body part to select a bone and show rotation rings. Drag the
轨道太短，请按住左键拖出一条路线|Path too short. Hold the left mouse button and draw a route.
轨道太短，请重新绘制|Path too short. Draw it again.
轨道至少需要 2 个点|A path needs at least two points
还没有关键帧。移动机位到起始构图 → 按 K 打帧 → 拖动时间轴 → 调整机位 → 再按 K。|No keyframes yet. Frame the starting shot, press K, move the playhead, adjust the camera, then press K again.
还没有角色。点击 + 或按|No characters yet. Click + or press
机位会像绑在人物身上一样：人物走到哪、转向哪，机位都保持在同一个相对位置（例如一直在背后中景）。用下面的快速机位一键摆好，或手动挪动机位——挪动后会自动按新位置重新锁定。定点跟拍会接管机位的位置和朝向，关键帧 / 轨道只保留焦距变化。|The camera preserves its position relative to the character as they move and turn. Apply a preset below or move it manually to relock the offset. Locked tracking controls position and orientation; keyframes/paths retain only focal-length changes.
机位位置不动（可配合关键帧或运动轨道），镜头自动转向人物。|Keep the camera in place (or use keyframes/path) and automatically aim at the character.
机位与人物一起平移，保持第 0 秒时的相对位置，但人物转身时机位方向不变（适合横移跟拍）。想让机位始终在人物背后，请选“定点跟拍”。|Translate with the character, preserving the offset at time zero without rotating as they turn. Choose Locked tracking to keep the camera behind them.
将用本地 AI 深度模型估计画面的三维结构，自动生成地面、墙面、天花板和家具/建筑体块，全程离线。|Use a local depth model to estimate 3D structure and generate floors, walls, ceilings and object blocks, entirely offline.
开发服务器没有返回结果|The development server returned no result
快速：尽量关闭模型思考，几秒出结果；精细：允许思考，更准但更慢|Fast: minimize reasoning for quicker results. Detailed: allow reasoning for higher accuracy at a slower speed.
密钥只保存在本机 userdata/ai（当前环境没有系统加密，以明文保存），不会进入安装包。|Keys are stored only in local userdata/ai. System encryption is unavailable in this environment, so storage is plain text. Do not redistribute this folder.
密钥只保存在本机 userdata/ai（用系统账户加密），不会进入安装包；请求由软件后台直接发给模型厂商。|Keys are stored locally in userdata/ai, encrypted for your OS account. Do not redistribute this folder. Requests go directly from the app to the provider.
描述镜头，例如：白色人物走到箱子旁挥手，切到2号机拍正面近景|Describe a shot, e.g. have the white character walk to a box and wave; cut to camera 2 for a front close shot
模型文件不存在：|Model file not found: 
拍摄高度 (m)  0 = 自动（按深度实测；平视≈人眼高度，明显俯拍才用高机位）|Camera height (m), 0 = auto (depth estimate; use higher values for clearly elevated shots)
拍摄水平视场角 FOV (°)  手机主摄≈70 · 广角≈100|Horizontal FOV (degrees), phone main lens ≈70 · wide angle ≈100
请先切换到“导演视角”再放置摄像机|Switch to Director view before placing a camera
让机位沿一条路线运动（推轨、跟拍、航拍）。在视口或小地图中画出路线即可，高度可用 H/V/斜向 或直接输入。|Move the camera along a dolly, tracking or aerial path. Draw in the viewport or minimap; use H/V/diagonal mode or enter height directly.
让角色沿路线走动：画好后自动生成匀速的行走动作，脚步与位移同步不打滑，起步、停步自然过渡；路线自动贴合白模地面。|Draw a character route to generate synchronized footsteps with natural starts/stops and terrain following.
绕 X、|around X, the
绕 Y、|around Y, and the
绕 Z、黄色外圈绕视线方向|around Z. The outer yellow ring rotates around the view axis.
提示：如需最大兼容性，可把 ffmpeg.exe 放到软件目录的 bin 文件夹，导出时自动启用。|For widest compatibility, put ffmpeg.exe in the app's bin folder; it will be used automatically for export.
提示：选中骨骼后，视口里会出现旋转环，这里也会出现 X / Y / Z 角度滑杆。静态姿势在没有动作片段覆盖的时间生效。|Select a bone to show rotation rings and X/Y/Z sliders. Static poses apply when no animation clip covers the current time.
推理中…（|Running inference… (
拖空白处旋转视角，中键平移，滚轮缩放；下方滑杆可精确输入角度 · Ctrl+Z 撤销|Drag empty space to orbit, middle-drag to pan, scroll to zoom. Use the sliders for precise angles. Ctrl+Z to undo.
未设置切换时，全程使用“当前机位”；选中机位后点击胶片图标添加镜头切换|Without camera cuts, the active camera is used throughout. Select a camera and click the film icon to add a cut.
未找到 Hips 骨骼：动作需要使用 Mixamo 命名的骨架|Hips bone not found: animations require Mixamo bone names
无法加载 onnxruntime-web (|Could not load onnxruntime-web (
先在场景里选中一个角色或摄像机，再绘制它的运动轨道|Select a character or camera before drawing its motion path
先在时间轴上选中动作片段 / 关键帧 / 镜头切换|Select a clip, keyframe or camera cut in the timeline first
新建一个机位，锁定在该人物的选定景别上（例如背面中景），人物沿轨道行走、转身时机位始终保持在同一相对位置。|Create a camera locked to the chosen shot of this character, preserving its relative position as the character moves and turns.
移动骨盆（可蹲下）|to move the pelvis (including crouching)
已在当前视角放置摄像机（拖动小地图 / 视口中的摄像机可调整）|Camera placed at the current view. Drag it in the viewport/minimap to adjust.
引导视频（推荐）：规则物体→盒体/棱柱/圆柱，不规则物体→剪影景片；原图机位下轮廓与原图一致，适合 Seedance / MiniMax H3|Guidance video (recommended): regular objects become boxes/prisms/cylinders; irregular objects become silhouette cards, matching the source camera for Seedance / MiniMax H3
隐藏白模轮廓线（推荐）：给 Seedance / MiniMax H3 做运镜 / 走位参考时，避免线条被当成画面内容|Hide blockout outlines (recommended for AI camera/motion references so outlines are not treated as scene content)
隐藏提示（右侧“姿势”面板可重新打开）|Hide tips (enable again in the Pose panel)
用一句话描述镜头：AI 摆人物、走位、动作、机位和切镜|Describe a shot: AI sets characters, movement, animation, cameras and cuts
右键拖动环顾 · 右键+滚轮 调速 · 按住移动键越久越快|Right-drag to look · right-button+scroll for speed · hold movement keys to accelerate
运动轨道：拖动整体平移时间，拖两端调整起止（速度随之改变），右键更多|Motion path: drag to shift timing; drag ends to change start/end and speed; right-click for more
在“机位视角”中查看实际取景；在白模场景中可用小地图实时查看视场角范围。想让机位一直跟在人物背后/侧面拍，到“跟拍/构图”页选“定点跟拍”。|Use Camera view to see the framing and the minimap to see the field of view. Choose Locked tracking in Tracking / framing to stay behind or beside a character.
在视口或小地图中按住左键拖动绘制（在当前高度平面上），松开即生成|Hold left mouse and draw in the viewport/minimap at the current height; release to create the path
在视口或小地图中按住左键沿地面拖动绘制（自动贴合白模地形），松开即生成|Hold left mouse and draw on the ground in the viewport/minimap; release to create a terrain-following path
这段时间里人物姿势由动作片段驱动，摆的静态姿势不会显示。移到没有动作的时间，或先停用这个片段再摆姿势。|An animation clip controls this character at the current time. Move outside the clip or disable it before editing a static pose.
这段时间人物由动作片段驱动，静态姿势不会显示。请移到没有动作的时间，或先停用该片段再摆姿势。|An animation clip controls this character at the current time. Move outside the clip or disable it before editing a static pose.
整理：移除悬空的小碎块（窗户、树冠、招牌等细节）|Clean up small floating fragments (windows, tree crowns, signs)
正在跟拍该人物：|Tracking this character: 
至少点击两个不同位置后才能生成轨道|Click at least two distinct positions to create a path
左 / 右按观众视角。切到“机位视角”(Tab) 或看右下角预览小窗确认取景。|Left/right are from the viewer's perspective. Use Camera view (Tab) or the preview to check framing.
AI 会摆好人物、道具和机位，安排走位、动作、景别和切镜。每次生成都可以一键撤销，也可以继续说“慢一点”“换个机位”来修改。|AI arranges characters, props, movement, animation, cameras and cuts. Undo each turn in one click, or refine it with requests such as “slower” or “use another camera”.
IK 链长：拖动手脚时，向躯干方向一起联动的骨骼数|IK chain length: how many bones toward the torso move when dragging a hand/foot
订阅 GLM Coding Plan 后使用专属 Coding 端点（与普通按量 API 不同）。|A GLM Coding Plan subscription uses its dedicated coding endpoint, separate from pay-as-you-go API access.
请求自动带 User-Agent: KimiCLI/1.3（与 JPAI 相同）；k3 为思考模型，速度较慢。|Automatically sends User-Agent: KimiCLI/1.3. k3 is a reasoning model and may be slower.
Token Plan 的 Key 以 tp- 开头，与按量 sk- Key 不能混用；Base URL 以 Token Plan 页面为准。|Token Plan keys start with tp- and cannot be mixed with pay-as-you-go sk- keys. Use the Base URL shown on your plan page.
deepseek-flash = DeepSeek-V4.1-Flash；快速档自动关闭思考。|deepseek-flash = DeepSeek-V4.1-Flash. Fast mode disables reasoning automatically.
指定一个 local_llm 目录（内含 runtime/llama-server.exe 和 models/*.gguf），例如 MiniMaxH3_Desktop 的 local_llm。首次调用时加载模型，空闲后自动释放显存。|Choose a local_llm folder containing runtime/llama-server.exe and models/*.gguf. Loads on first use and releases GPU memory after inactivity.
LM Studio 默认地址为 http://127.0.0.1:1234/v1。|LM Studio's default endpoint is http://127.0.0.1:1234/v1.
可用于各家提供的 /anthropic 兼容地址。|Supports providers offering an Anthropic-compatible endpoint.
`;

export const en = Object.freeze(Object.fromEntries(pairs.trim().split('\n').map(line => {
  const at = line.indexOf('|'); return [line.slice(0, at).trim(), line.slice(at + 1).trim()];
})));

// Numbered placeholders preserve dynamic values and user names without translating them.
export const templates = Object.freeze({
  '找到 {0} 个模型：{1}': 'Found {0} models: {1}',
  '拉取到 {0} 个模型，已在上方列出，点一下即可选择': 'Fetched {0} models; select one from the list above',
  '连接正常：{0} · {1} 秒 · {2}': 'Connection OK: {0} · {1} s · {2}',
  'AI 导演将使用：{0}': 'AI Director will use: {0}',
  '将按时间轴“镜头切换”自动切换机位（{0} 个切换点）。': 'Follow timeline camera cuts automatically ({0} cut points).',
  '未设置镜头切换，全程使用当前机位「{0}」。可在时间轴上用胶片图标添加镜头切换。': 'No camera cuts: use the active camera “{0}” throughout. Add cuts with the film icon in the timeline.',
  '{0} · {1}×{2} · {3} 帧': '{0} · {1}×{2} · {3} frames',
  '已保存到：{0}': 'Saved to: {0}',
  '截图已保存：{0}': 'Screenshot saved: {0}',
  '已导入 {0} 个动作': 'Imported {0} animations',
  '3D导演台 {0}': '3D Director Studio {0}',
  '{0}：已在 {1}s 打关键帧': '{0}: keyframe added at {1}s',
  '镜头切换：{0}s → {1}': 'Camera cut: {0}s → {1}',
  '已打开：{0}': 'Opened: {0}',
  '⚠ 当前时间有动作「{0}」在播放': '⚠ Animation “{0}” is playing at this time',
  '跳到 {0} 秒': 'Jump to {0} s',
  '{0} · 局部旋转 (°)': '{0} · local rotation (degrees)',
  '删除动作 “{0}” ？': 'Delete animation “{0}”?',
  '已添加：{0}': 'Added: {0}',
  '已选择 {0} 个文件': '{0} files selected',
  '当前机位：{0}': 'Active camera: {0}',
  '正在{0}：{1}（在“跟拍/构图”页修改）': 'Tracking ({0}): {1} (edit in Tracking / framing)',
  '在 {0} 打关键帧 (K)': 'Add keyframe at {0} (K)',
  '已生成「{0}」运镜': 'Camera motion “{0}” created',
  '{0}：{1} 秒': '{0}: {1} s',
  '已自动添加循环{0}动作（时间轴 ⟳ 片段，可替换为动作库中的其它行走/跑步）': 'Looping {0} animation added (⟳ clip); replace it with another walk/run animation if needed',
  '阵列复制 · {0}': 'Crowd array · {0}',
  '已生成 {0} 个群演角色': 'Created {0} crowd characters',
  '快速机位（相对{0}的朝向）': 'Quick camera positions (relative to {0})',
  '（已在 {0} 打关键帧）': '(keyframed at {0})',
  '已新建“{0}”并设为当前机位：人物走到哪、转向哪，它都保持{1}。按 Tab 查看机位视角': 'Created and activated “{0}”: preserves {1} as the character moves and turns. Press Tab for Camera view.',
  '白模资产 · {0}': 'Blockout asset · {0}',
  '白模体块 · {0} ({1})': 'Blockout object · {0} ({1})',
  '完成 ({0} 点)': 'Finish ({0} points)',
  '已生成{0}轨道：{1} 米 · {2} 秒{3}': 'Created {0} path: {1} m · {2} s{3}',
  '已删除 {0} 条运动轨道；对象和人物动作均已保留': 'Deleted {0} motion paths; objects and character animations retained',
  '已移动骨盆（{0}）{1}': 'Hips moved ({0}){1}',
  '已更新{0} · IK 联动 {1} 个关节': 'Updated {0} · IK chain of {1} joints',
  '拖动：IK（{0} 节联动）': 'Drag: IK ({0} linked bones)',
  '当前 {0} 秒正在播放动作「{1}」': 'Animation “{1}” is playing at {0} s',
  '{0} 节 · {1}': '{0} bones · {1}',
  '姿势编辑 · {0} · {1}': 'Pose editing · {0} · {1}',
  '姿势编辑 · {0}': 'Pose editing · {0}',
  '运镜 · {0}': 'Camera movement · {0}',
  '{0}（右键删除，拖动调整切换时间）': '{0} (right-click to delete; drag to retime cut)',
  '关键帧 {0}s ({1})': 'Keyframe {0}s ({1})',
  '轨道 {0} m · {1} s · {2} m/s': 'Path {0} m · {1} s · {2} m/s',
  '加载深度模型（{0}）…': 'Loading depth model ({0})…',
  '自动判断为{0}场景': 'Auto-detected {0} scene',
  '白模已生成：{0} 个体块 · 用时 {1} 秒': 'Blockout created: {0} objects · {1} s',
  '已添加白模资产：{0}': 'Blockout asset added: {0}',
  '{0} · {1} 个体块 · {2}': '{0} · {1} blockout objects · {2}',
  '{0} · 拍摄高度 {1} m · FOV {2}° · 俯仰 {3}°': '{0} · camera height {1} m · FOV {2}° · pitch {3}°',
  '手动搭建的白模 · {0} 个体块': 'Manual blockout · {0} objects',
  '已移除 {0} 个悬空碎块': 'Removed {0} floating fragments',
  '{0} · 速度 {1} m/s{2}{3}': '{0} · speed {1} m/s{2}{3}',
  '已在小地图位置放置 {0}': 'Placed {0} at the minimap position',
  '「{0}」对应 {1} 个同色人物，已选第一个「{2}」': '“{0}” matches {1} characters of that color; selected the first, “{2}”',
  '位置 between 找不到：{0}': 'Could not resolve between position: {0}',
  '找不到「{0}」': '“{0}” was not found',
  '朝向目标「{0}」找不到': 'Facing target “{0}” was not found',
  '挪动「{0}」': 'Moved “{0}”',
  '新建人物「{0}」（{1}）': 'Created character “{0}” ({1})',
  '新建道具「{0}」': 'Created prop “{0}”',
  '新建机位「{0}」': 'Created camera “{0}”',
  '无法识别的时间「{0}」，已接在上一个动作后面': 'Unrecognized time “{0}”; appended after the previous action',
  '动作库里没有「{0}」{1}': 'Animation “{0}” is not in the library{1}',
  '，用「{0}」代替': '; using “{0}” instead',
  '动作 {0}：找不到人物「{1}」，已跳过': 'Action {0}: character “{1}” not found; skipped',
  '动作 {0}：找不到目标「{1}」': 'Action {0}: target “{1}” not found',
  '「{0}」已经在{1}旁边，不需要移动': '“{0}” is already beside {1}; no movement needed',
  '「{0}」{1}–{2} {3}到{4}（{5} 米）': '“{0}” {1}–{2}: {3} to {4} ({5} m)',
  '动作 {0}：找不到攻击目标「{1}」': 'Action {0}: attack target “{1}” not found',
  '「{0}」的「{1}」多冲 {2} 米直接打到「{3}」': '“{0}” extends “{1}” by {2} m to hit “{3}”',
  '，{0} 击中「{1}」': '; {0} hits “{1}”',
  '「{0}」{1}，「{2}」改为「{3}」': '“{0}” {1}; replaced “{2}” with “{3}”',
  '（被「{0}」击中{1}）': '(hit by “{0}”{1})',
  '，击退 {0} 米': '; knocked back {0} m',
  '动作 {0}：找不到要跨越的「{1}」': 'Action {0}: obstacle “{1}” not found',
  '为了给起跳留出距离，把「{0}」的起始位置往后挪了 {1} 米': 'Moved the start of “{0}” back by {1} m to allow takeoff',
  '为了给跨越落地后的「{0}」留出距离，把「{1}」往后挪了 {2} 米': 'Moved “{1}” back by {2} m to allow landing clearance for “{0}”',
  '跨过「{0}」': 'Vault over “{0}”',
  '「{0}」由走位自动添加，请用 walk_to / run_to': '“{0}” is added automatically by movement; use walk_to / run_to',
  '没有姿势「{0}」': 'Pose “{0}” was not found',
  '「{0}」静态姿势：{1}': '“{0}” static pose: {1}',
  '转向（{0}）找不到目标「{1}」': 'Turn ({0}): target “{1}” not found',
  '「{0}」面向「{1}」': '“{0}” faces “{1}”',
  '「{0}」{1} 转身面向「{2}」': '“{0}” {1}: turns to face “{2}”',
  '不支持的动作类型「{0}」（{1}）': 'Unsupported action type “{0}” ({1})',
  '没有景别「{0}」，已用正面中景': 'Shot preset “{0}” not found; using front medium',
  '{0} 切回「{1}」': '{0}: cut back to “{1}”',
  '「{0}」在多个镜头里用了不同景别，已改为固定机位逐段切换，不再跟拍': '“{0}” uses different framings across shots; converted to fixed cameras with cuts instead of tracking',
  '没有运镜「{0}」': 'Camera movement “{0}” was not found',
  '「{0}」跟拍时不能叠加运镜「{1}」，已忽略运镜': '“{0}” cannot combine tracking with “{1}”; camera motion ignored',
  '「{0}」{1}运镜 {2}–{3}': '“{0}” {1}: camera movement {2}–{3}',
  '，双人构图（按 {0} 击中瞬间）': '; two-person framing (at hit time {0})',
  '，按倒地姿态构图（{0}）': '; frame the falling pose ({0})',
  '，按 {0} 的姿态构图': '; frame pose at {0}',
  '{0} 切到「{1}」：{2}{3}（主体：{4}{5}{6}）': '{0}: cut to “{1}”: {2}{3} (subject: {4}{5}{6})',
  '镜头 {0}：找不到主体「{1}」，只设置了切镜': 'Shot {0}: subject “{1}” not found; added only the camera cut',
  '{0} 切到「{1}」': '{0}: cut to “{1}”',
  '总时长 {0} 秒': 'Total duration: {0} s',
  '已保存：{0}': 'Saved: {0}',
  '删除项目 “{0}” ？': 'Delete project “{0}”?',
  '裁剪 / 变速 · {0}': 'Trim / speed · {0}',
  '原始时长 {0} 秒': 'Original duration: {0} s',
  '已保存到动作库：{0}': 'Saved to animation library: {0}',
  '共 {0} 个模型': '{0} models',
  '匹配 {0} / {1} 个模型': '{0} / {1} matching models',
  '已保存（末四位 {0}），留空则不修改': 'Saved (ending {0}); leave blank to keep',
  '默认 {0}': 'Default: {0}',
  '正在生成… 已收到 {0} 字（{1} 秒）': 'Generating… {0} characters received ({1} s)',
  '模型思考中… {0} 字（{1} 秒）': 'Model reasoning… {0} characters ({1} s)',
  '{0}…（{1} 秒）': '{0}… ({1} s)',
  '{0} 秒': '{0} s',
  '{0} 个体块': '{0} blockout objects',
  '正在跟拍该人物：{0}': 'Tracking this character: {0}',
  '输出 {0} × {1} · {2} fps · {3} 秒 · 共 {4} 帧 · 画幅 {5}': 'Output {0} × {1} · {2} fps · {3} s · {4} frames · aspect {5}',
  '渲染并编码：{0} / {1} 帧': 'Rendering and encoding: {0} / {1} frames',
  '长度 {0} m · 时长 {1} s · 平均 {2} m/s · {3} 个控制点': 'Length {0} m · duration {1} s · average {2} m/s · {3} control points',
  '循环 {0}s · 起点 {1}s': 'Loop {0}s · start {1}s',
  '{0}s · 起点 {1}s': '{0}s · start {1}s',
  '导入完成：{0} 个动作': 'Imported {0} animations',
  '导入完成：{0} 个动作，失败 {1}': 'Imported {0} animations; {1} failed',
  '将新增 {0} 个角色（最多 20×20）。当前角色在第 1 行第 1 列，列向其右手方向、行向其身后展开。': 'Add {0} characters (up to 20×20). The current character is at row 1, column 1; columns extend to its right and rows behind it.',
});
