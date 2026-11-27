# AGENTS.md - 项目开发指南

## 项目概述

- **项目名称**: (智慧能源管理系统)
- **版本**: 4.6.0
- **技术栈**: Spring Boot 2.7.9 + MyBatis-Plus + Vue 2 + Element UI
- **JDK 要求**: JDK 1.8（**强制要求**，不兼容 JDK 17+）
- **本地后端端口**: `18088`（⚠️ 不能使用 8088，见下方"端口保留段"经验）

## 本地开发环境

### 中间件（Docker）

```bash
# 启动所有中间件
docker compose up -d

# 涉及容器：shared-mysql, shared-redis, shared-rabbitmq, shared-emqx, shared-tdengine
# ⚠️ shared-rabbitmq 必须暴露 5672/15672（用户 rabbitmq/rabbitmqpassword，vhost=admin_vhost）
# ⚠️ shared-emqx 必须暴露 1883/8083/8081/18083（账号 admin/public）
```

### 后端启动

```bash
# ⚠️ 重要：如果使用 JDK 17+，必须添加 --add-opens 参数
# 详见 docs/部署指南/打包部署常见问题.md 第十一章
# 已封装脚本：tmp-jar-fix/start_backend_capture.bat（输出日志到 backend_run.log）

java --add-opens java.base/java.lang=ALL-UNNAMED \
     --add-opens java.base/java.lang.reflect=ALL-UNNAMED \
     --add-opens java.base/java.math=ALL-UNNAMED \
     --add-opens java.base/java.util=ALL-UNNAMED \
     --add-opens java.base/java.util.concurrent=ALL-UNNAMED \
     --add-opens java.base/java.net=ALL-UNNAMED \
     --add-opens java.base/java.io=ALL-UNNAMED \
     --add-opens java.base/java.nio=ALL-UNNAMED \
     --add-opens java.base/sun.nio.ch=ALL-UNNAMED \
     --add-opens java.base/sun.security.ssl=ALL-UNNAMED \
     -jar zhurong-ems-admin/target/zhurong-ems-admin.jar \
     --spring.profiles.active=local \
     --server.port=18088 \
     --server.servlet.context-path=/autoee-iot-ems \
     --spring.datasource.dynamic.datasource.td.enabled=false
# 访问 http://localhost:18088/autoee-iot-ems/actuator/health 应返回 {"status":"UP"}
```

### 前端启动

```bash
cd zhurong-admin-ui
npm install
npm run dev
# 访问 http://localhost:9029
```

## 已知问题与经验教训

### 1. JDK 兼容性（高频问题）

**症状**: 所有页面报"系统内部错误"，API 返回 500 + `InaccessibleObjectException`

**原因**: JDK 9+ 模块系统禁止 CGLIB 反射访问 `java.lang.ClassLoader`

**解决**: 启动时添加 `--add-opens` 参数（见上方启动命令）

### 2. 数据库表缺失

**症状**: 特定模块报 500

**排查**: 检查 `.dev/dumps/ems_full.sql` 中是否有对应的建表语句

**解决**: 在 MySQL 中执行缺失表的 DDL

### 3. MyBatis-Plus 逻辑删除

- `del_flag`: `0` = 存在, `2` = 删除
- 实体类中使用 `@TableLogic` 注解

### 4. 主键策略

- 使用雪花算法 (`ASSIGN_ID`)
- 实体类中 `@TableId(value = "xxx_id")`

### 5. Windows 端口保留段（本机发原本地开发）

**症状**: 后端反复报 `Port 8088 was already in use` / `APPLICATION FAILED TO START`，但 `netstat -ano | findstr :8088` 完全无监听；PowerShell 测试绑定报 `An attempt was made to access a socket in a way forbidden by its access permissions`。

**原因**: Hyper-V / Docker Desktop 会把一段 TCP 端口动态保留（本机当前保留段包含 `8061-8160`，8088 恰在其中），导致任何进程都无法绑定该端口。

**排查**: `netsh interface ipv4 show excludedportrange protocol=tcp` 查看保留段；用 PowerShell `TcpListener` 批量测试端口绑定。

**解决**: 本地后端端口改用 `18088`（已实测可绑定），前端 `.env.development` 的 `VUE_APP_BASE_API` 与 `vue.config.js` proxy target 同步改为 `http://localhost:18088/autoee-iot-ems`。生产/容器内 8088 不受影响（容器内不占用宿主保留段）。

### 6. 共享中间件容器必须暴露端口

**症状**: 后端日志日志不断报 `ConnectException: Connection refused`。

**原因**: 经 `docker compose up -d` 拉起的 `shared-*` 容器可能缺少宿主端口映射。

**解决**（Docker Desktop 下重建容器并加 `-p` 映射）:
- `shared-redis`: `-p 6379:6379`，且必须带 `--requirepass difyai123456`（在容器内 `--requirepass` 参数用 `redis-server --requirepass difyai123456` 或 `command` 覆盖）。
- `shared-rabbitmq`: `-p 5672:5672 -p 15672:15672`，用户 `rabbitmq / rabbitmqpassword`，vhost `admin_vhost`（definitions.json 挂载到 `/etc/rabbitmq/definitions.json`，rabbitmq.conf 配 `management.load_definitions`）。绑定挂载源在 Docker Desktop 下不可直接复用宿主绝对路径，需先从原容器 `docker cp` 出配置文件再用正斜杠绝对路径挂载。
- `shared-emqx`: `-p 1883:1883 -p 8083:8083 -p 8081:8081 -p 18083:18083`（账号 admin/public）。

### 7. 启动后端可靠方式

- 直接用改好的 `tmp-jar-fix\start_backend_capture.bat`（已含 `--add-opens` 和 18088 端口）。用 `Start-Process -FilePath "cmd.exe" -ArgumentList "/c <bat路径>" -WindowStyle Hidden` 拉起，日志写入 `tmp-jar-fix\backend_run.log`。
- ⚠️ 不要用 PowerShell `Start-Process -RedirectStandardOutput/-RedirectStandardError` 且无 `-WindowStyle Hidden` 的方式启动长驻 java：可能导致 `ChildProcess.kill` 报错且残留进程占端口，引发后续"端口已被占用"。启动前先 `Get-CimInstance Win32_Process -Filter "Name='java.exe'" | ? {$_.CommandLine -match 'zhurong-ems-admin'}` 清理旧实例。

## 项目结构

```
zhurong-ems-admin/          # Controller 层
zhurong-ems-system/         # Domain / Service / Mapper 层
zhurong-ems-framework/      # 拦截器、异常处理、配置
zhurong-ems-common/         # 公共工具、异常定义
zhurong-admin-ui/           # Vue 2 前端
```

## API 路径约定

- 前缀: `/system/xxx`
- 列表: `GET /system/xxx/list`
- 详情: `GET /system/xxx/{id}`
- 新增: `POST /system/xxx`
- 修改: `PUT /system/xxx`
- 删除: `DELETE /system/xxx/{id}`

## 数据库配置

- 数据库名: `autoee_ems`
- 地址: `localhost:3306`（本地）/ `shared-mysql:3306`（Docker）
- 用户: `root` / 密码: `123456`

## Redis 配置

- 地址: `localhost:6379`
- 密码: `difyai123456`

> 注意: Docker 中的 `shared-redis` 容器必须带 `--requirepass difyai123456` 启动，否则后端认证会报错。

## 登录账号

- 用户名: `admin`
- 密码: `123456`

<!-- BEGIN trae-sync:project-memory -->
## 项目约束与经验（迁移自 Trae memory/projects/-d-code-gitcp-inspur-ems-deep-ems0--p2-8a032390b1e8f1aca10b/project_memory.md）

## Hard Constraints
- Local development must use shared-infra middleware (D:\code\shared-infra) with localhost connections
- Production deployment scripts (docker-compose-54.yml) must remain unchanged
- TDengine 3.3.6.13 requires password complexity (uppercase, lowercase, numbers/special characters) and does not support 'CREATE USER IF NOT EXISTS'
- Do not override TDengine root password with TAOS_ROOT_PASSWORD (causes entrypoint login failure and restart loop)
- Do not use custom command with TDengine container (conflicts with built-in entrypoint)

## Engineering Conventions
- Backend local development uses 'local' profile with application-local.yml (classpath:zhurong-ems-admin/src/main/resources/)
- Frontend dev server runs on port 9029 (npm run dev in zhurong-admin-ui); local backend on 18088 (NOT 8088, Hyper-V reserved range). Frontend VUE_APP_BASE_API / vue.config.js proxy target = http://localhost:18088/autoee-iot-ems
- Frontend login token cookie key is 'Admin-Token-ems-20080'; local captcha is disabled (captchaEnabled=false)
- Vue 2.6 templates must use v-bind (:yName) instead of mustache interpolation in attributes
- MySQL data migration from original volume uses temporary read-only container (ems-mysql-export.yml) to avoid port conflicts
- Spec 驱动开发：根目录 spec.md（规格）/ checklist.md（验收清单）/ tasks.md（任务拆解）为开发依据
- 医院智慧能源决策系统为加性开发：原系统全部功能保留不改，新增模块/页面叠加开发；数据采集走 IOT 平台 HTTP 回调（非 MQTT）

## Lessons Learned
- shared-infra Redis has password 'difyai123456' (initial assumption of no password was incorrect)
- Pointing additional-location to entire resources directory triggers YAML errors from Maven placeholder filtering
- TDengine 3.3.6.13 image's built-in entrypoint automatically initializes SQL files and starts taosd
- 前端动态路由（RuoYi /getRouters + filterAsyncRouter + router.addRoutes，见 zhurong-admin-ui/src/store/modules/permission.js）两个易踩坑：① sidebar 与 rewrite 两次 filterAsyncRouter 必须各用独立去重 Set，共享会导致 rewriteRoutes 被同名 dedup 清空、所有菜单 404；② 后端 sys_menu 存在跨菜单重名 name（Monitor×3/Config×2/Dashboard×2/Charging-station×2），vue-router 3.4.9 matcher 同名后注册覆盖先注册，已在 filterAsyncRouter 内对重复 name 自动改名 name_path 规避
- 目录型菜单裸路径（如 /monitor）404 是预期：后端 redirect='noRedirect' 仅表示面包屑不可点，会被 * 兜底到 404；判断路由是否正常永远看叶子 URL（/monitor/online），不要看裸目录。外链菜单 http(s):// 开头经 SidebarItem.resolvePath 新标签打开，不进 vue-router
- store.state.permission.routes 有数据 ≠ 路由已注册进 matcher；HMR 改路由代码后必须整页刷新/重登触发路由守卫。排查可用 node require 项目真实 vue-router + 真实 /getRouters 数据跑 addRoutes 后 router.match() 复现，详见 docs/部署指南/前端开发发布经验.md 第 9 节
- 清理 node 进程勿用 Get-Process node | Stop-Process（会误杀 9029 dev server）；按 CommandLine 过滤 vue-cli/webpack
<!-- END trae-sync:project-memory -->
