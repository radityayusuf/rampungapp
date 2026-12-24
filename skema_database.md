# Skema Database

## 1. Domain Identitas & Workspace

### 1.1 users

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| name | VARCHAR(120) | NOT NULL | |
| email | VARCHAR(190) | UNIQUE, NOT NULL | |
| password_hash | VARCHAR(255) | NULL | NULL jika hanya login Google |
| google_id | VARCHAR(190) | NULL, UNIQUE | |
| email_verified_at | TIMESTAMP | NULL | |
| is_superadmin | TINYINT(1) | DEFAULT 0 | |
| last_login_at | TIMESTAMP | NULL | |
| created_at | TIMESTAMP | NULL | |
| updated_at | TIMESTAMP | NULL | |

**Index:** email, google_id, is_superadmin

### 1.2 plans

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| code | VARCHAR(30) | UNIQUE, NOT NULL | free/pro/business/enterprise |
| name | VARCHAR(80) | NOT NULL | |
| price_monthly | DECIMAL(15,2) | DEFAULT 0 | |
| price_yearly | DECIMAL(15,2) | DEFAULT 0 | 10 bulan untuk 12 bulan |
| max_members | INT UNSIGNED | NULL | NULL = tanpa batas |
| max_active_projects | INT UNSIGNED | NULL | NULL = tanpa batas |
| storage_bytes | BIGINT UNSIGNED | NULL | |
| max_modules | INT UNSIGNED | DEFAULT 0 | |
| features_json | JSON | NULL | |
| is_active | TINYINT(1) | DEFAULT 1 | |
| created_at | TIMESTAMP | NULL | |
| updated_at | TIMESTAMP | NULL | |

**Index:** code, is_active

### 1.3 workspaces

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| name | VARCHAR(150) | NOT NULL | |
| slug | VARCHAR(150) | UNIQUE, NOT NULL | |
| owner_id | BIGINT UNSIGNED | FK → users.id, ON DELETE RESTRICT | |
| plan_id | BIGINT UNSIGNED | FK → plans.id, ON DELETE RESTRICT | |
| plan_expires_at | TIMESTAMP | NULL | |
| trial_used_at | TIMESTAMP | NULL | |
| rev | BIGINT UNSIGNED | DEFAULT 0 | rev atomik untuk sinkronisasi |
| storage_used_bytes | BIGINT UNSIGNED | DEFAULT 0 | |
| created_at | TIMESTAMP | NULL | |
| updated_at | TIMESTAMP | NULL | |
| deleted_at | TIMESTAMP | NULL | soft delete |

**Index:** owner_id, plan_id, slug

### 1.4 workspace_members

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| workspace_id | BIGINT UNSIGNED | FK → workspaces.id, ON DELETE CASCADE | |
| user_id | BIGINT UNSIGNED | FK → users.id, ON DELETE CASCADE | |
| role | ENUM('owner','admin','member') | NOT NULL | kolom lama transisi (kunci tetap `owner`/`admin`; label UI Pemilik/Pengelola); otorisasi memakai `role_id` |
| role_id | BIGINT UNSIGNED | FK → roles.id, ON DELETE SET NULL | peran workspace (bawaan/kustom) |
| joined_at | TIMESTAMP | NULL | |
| created_at | TIMESTAMP | NULL | |
| updated_at | TIMESTAMP | NULL | |

**Unique:** (workspace_id, user_id)
**Index:** workspace_id, user_id, (workspace_id, role)

### 1.5 workspace_invitations

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| workspace_id | BIGINT UNSIGNED | FK → workspaces.id, ON DELETE CASCADE | |
| email | VARCHAR(190) | NOT NULL | |
| role | ENUM('admin','member') | NOT NULL | |
| token | VARCHAR(64) | UNIQUE, NOT NULL | |
| invited_by | BIGINT UNSIGNED | FK → users.id, ON DELETE SET NULL | |
| expires_at | TIMESTAMP | NOT NULL | |
| accepted_at | TIMESTAMP | NULL | |
| created_at | TIMESTAMP | NULL | |
| updated_at | TIMESTAMP | NULL | |

**Index:** workspace_id, email, token

### 1.6 personal_access_tokens

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| user_id | BIGINT UNSIGNED | FK → users.id, ON DELETE CASCADE | |
| name | VARCHAR(120) | NOT NULL | |
| token_hash | VARCHAR(255) | NOT NULL | |
| last_used_at | TIMESTAMP | NULL | |
| expires_at | TIMESTAMP | NULL | |
| created_at | TIMESTAMP | NULL | |
| updated_at | TIMESTAMP | NULL | |

**Index:** user_id, token_hash

### 1.7 password_reset_tokens

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| email | VARCHAR(190) | PK | |
| token_hash | VARCHAR(255) | NOT NULL | |
| created_at | TIMESTAMP | NULL | |
| expires_at | TIMESTAMP | NOT NULL | |
| used_at | TIMESTAMP | NULL | |

**Index:** email, expires_at

### 1.8 permissions

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| code | VARCHAR(80) | PK | mis. `keuangan.manage`, `proyek.scope_assigned` |
| page | VARCHAR(40) | NOT NULL | kelompok halaman UI (`proyek`, `keuangan`, …) |
| category | VARCHAR(10) | NOT NULL | view / manage / extra |
| label | VARCHAR(120) | NOT NULL | |
| description | VARCHAR(255) | NULL | |
| position | INT UNSIGNED | DEFAULT 0 | urutan tampilan |

### 1.9 roles

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| workspace_id | BIGINT UNSIGNED | FK → workspaces.id, ON DELETE CASCADE | |
| key | VARCHAR(50) | NOT NULL | owner/admin/member/finance/viewer atau slug kustom (label UI bawaan: Pemilik/Pengelola/Anggota/Keuangan/Klien) |
| name | VARCHAR(80) | NOT NULL | |
| description | VARCHAR(255) | NULL | |
| is_owner | TINYINT(1) | DEFAULT 0 | peran Pemilik terkunci |
| is_system | TINYINT(1) | DEFAULT 0 | preset bawaan (bisa diubah izinnya/di-reset, tak bisa dihapus) |
| position | INT UNSIGNED | DEFAULT 0 | |
| created_at / updated_at | TIMESTAMP | NULL | |

**Unique:** (workspace_id, key)
**Index:** workspace_id

### 1.10 role_permissions

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| role_id | BIGINT UNSIGNED | FK → roles.id, ON DELETE CASCADE | PK komposit |
| code | VARCHAR(80) | FK → permissions.code, ON DELETE CASCADE | PK komposit |

**PK:** (role_id, code)
**Index:** code

### 1.11 platform_admins

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| user_id | BIGINT UNSIGNED | FK → users.id, ON DELETE CASCADE, UNIQUE | akun di tabel users |
| granted_by | BIGINT UNSIGNED | FK → users.id, ON DELETE SET NULL, NULL | |
| granted_at | TIMESTAMP | DEFAULT now | |
| revoked_at | TIMESTAMP | NULL | diisi saat grant dicabut |
| note | VARCHAR(255) | NULL | |

**Unique:** user_id
**Catatan:** sumber kebenaran superadmin platform; `SUPERADMIN_EMAILS` hanya bootstrap.

### 1.12 audit_events

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| workspace_id | BIGINT UNSIGNED | NULL | null = aksi level platform |
| actor_id | BIGINT UNSIGNED | NULL | |
| action | VARCHAR(80) | NOT NULL | mis. `role.updated`, `member.role_changed`, `admin.granted` |
| target_type | VARCHAR(40) | NULL | role/user/workspace/payment/… |
| target_id | VARCHAR(100) | NULL | |
| meta_json | TEXT | NULL | JSON perubahan |
| ip | VARCHAR(64) | NULL | |
| created_at | TIMESTAMP | DEFAULT now | |

**Index:** (workspace_id, created_at), (actor_id, created_at), (action, created_at)
**Catatan:** hanya ditulis server; tidak pernah menjadi koleksi `/sync`.

---

## 2. Domain Proyek & Tugas

### 2.1 project_templates

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| workspace_id | BIGINT UNSIGNED | FK → workspaces.id, ON DELETE CASCADE | |
| name | VARCHAR(150) | NOT NULL | |
| structure_json | JSON | NOT NULL | |
| created_by | BIGINT UNSIGNED | FK → users.id, ON DELETE SET NULL | |
| created_at | TIMESTAMP | NULL | |
| updated_at | TIMESTAMP | NULL | |

**Index:** workspace_id

### 2.2 projects

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| workspace_id | BIGINT UNSIGNED | FK → workspaces.id, ON DELETE CASCADE | |
| name | VARCHAR(200) | NOT NULL | |
| description | TEXT | NULL | |
| status | ENUM('active','archived') | DEFAULT 'active' | |
| owner_id | BIGINT UNSIGNED | FK → users.id, ON DELETE SET NULL | pembuat proyek; selalu Manajer proyek |
| start_date | DATE | NULL | |
| due_date | DATE | NULL | |
| template_id | BIGINT UNSIGNED | FK → project_templates.id, ON DELETE SET NULL | |
| enable_epics | TINYINT(1) | DEFAULT 0 | fitur Epic opsional per proyek |
| enable_sprints | TINYINT(1) | DEFAULT 0 | fitur Sprint & Backlog opsional per proyek |
| board_swimlane | VARCHAR(30) | DEFAULT 'none' | none/assignee/priority/epic/label |
| wip_limits_json | TEXT | NULL | batas WIP per status, mis. {"in_progress":3} |
| created_at | TIMESTAMP | NULL | |
| updated_at | TIMESTAMP | NULL | |
| deleted_at | TIMESTAMP | NULL | soft delete |

**Index:** workspace_id, (workspace_id, status), owner_id, due_date

### 2.3 project_members

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| project_id | BIGINT UNSIGNED | FK → projects.id, ON DELETE CASCADE | |
| user_id | BIGINT UNSIGNED | FK → users.id, ON DELETE CASCADE | |
| role | ENUM('manager','member','viewer') | DEFAULT 'member' | Manajer / Anggota / Penonton (hanya baca) |
| created_at | TIMESTAMP | NULL | |
| updated_at | TIMESTAMP | NULL | |

**Unique:** (project_id, user_id)
**Index:** project_id, user_id

### 2.4 project_views

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| project_id | BIGINT UNSIGNED | FK → projects.id, ON DELETE CASCADE | |
| type | ENUM('kanban','list','calendar','timeline','table','docs','backlog') | NOT NULL | |
| config_json | JSON | NULL | |
| position | INT UNSIGNED | DEFAULT 0 | |
| created_at | TIMESTAMP | NULL | |
| updated_at | TIMESTAMP | NULL | |

**Index:** project_id, (project_id, type)

### 2.5 tasks

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| workspace_id | BIGINT UNSIGNED | FK → workspaces.id, ON DELETE CASCADE | |
| project_id | BIGINT UNSIGNED | FK → projects.id, ON DELETE CASCADE | |
| parent_task_id | BIGINT UNSIGNED | FK → tasks.id, ON DELETE CASCADE, NULL | self-FK subtask |
| title | VARCHAR(255) | NOT NULL | |
| description | TEXT | NULL | |
| status | VARCHAR(50) | DEFAULT 'todo' | |
| priority | ENUM('low','medium','high','urgent') | DEFAULT 'medium' | |
| assignee_id | BIGINT UNSIGNED | FK → users.id, ON DELETE SET NULL | |
| due_date | DATE | NULL | |
| position | INT UNSIGNED | DEFAULT 0 | |
| completed_at | TIMESTAMP | NULL | |
| type | VARCHAR(20) | DEFAULT 'task' | task/story/bug/epic |
| epic_id | BIGINT UNSIGNED | FK → tasks.id, ON DELETE SET NULL, NULL | self-FK Epic induk multi-level (proyek sama, tanpa siklus) |
| sprint_id | BIGINT UNSIGNED | FK → sprints.id, ON DELETE SET NULL, NULL | NULL = Backlog |
| story_points | DECIMAL(6,2) | NULL | poin cerita (boleh kosong) |
| component_id | BIGINT UNSIGNED | FK → project_components.id, ON DELETE SET NULL, NULL | komponen proyek |
| fix_version_id | BIGINT UNSIGNED | FK → project_versions.id, ON DELETE SET NULL, NULL | versi/rilis perbaikan |
| created_at | TIMESTAMP | NULL | |
| updated_at | TIMESTAMP | NULL | |
| deleted_at | TIMESTAMP | NULL | soft delete |

**Index:** workspace_id, project_id, parent_task_id, assignee_id, (workspace_id, assignee_id, status), (project_id, status), due_date, epic_id, sprint_id, component_id, fix_version_id

### 2.6 task_labels

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| workspace_id | BIGINT UNSIGNED | FK → workspaces.id, ON DELETE CASCADE | |
| name | VARCHAR(80) | NOT NULL | |
| color | VARCHAR(20) | NULL | hex |
| created_at | TIMESTAMP | NULL | |
| updated_at | TIMESTAMP | NULL | |

**Unique:** (workspace_id, name)

### 2.7 task_label_pivot

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| task_id | BIGINT UNSIGNED | FK → tasks.id, ON DELETE CASCADE | PK komposit |
| label_id | BIGINT UNSIGNED | FK → task_labels.id, ON DELETE CASCADE | PK komposit |

**PK:** (task_id, label_id)

### 2.8 task_dependencies

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| task_id | BIGINT UNSIGNED | FK → tasks.id, ON DELETE CASCADE | |
| depends_on_task_id | BIGINT UNSIGNED | FK → tasks.id, ON DELETE CASCADE | |
| created_at | TIMESTAMP | NULL | |

**Unique:** (task_id, depends_on_task_id)
**Index:** task_id, depends_on_task_id

### 2.9 task_comments

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| task_id | BIGINT UNSIGNED | FK → tasks.id, ON DELETE CASCADE | |
| user_id | BIGINT UNSIGNED | FK → users.id, ON DELETE CASCADE | |
| body | TEXT | NOT NULL | |
| created_at | TIMESTAMP | NULL | |
| updated_at | TIMESTAMP | NULL | |
| deleted_at | TIMESTAMP | NULL | |

**Index:** task_id, user_id

### 2.10 comment_mentions

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| comment_id | BIGINT UNSIGNED | FK → task_comments.id, ON DELETE CASCADE | |
| mentioned_user_id | BIGINT UNSIGNED | FK → users.id, ON DELETE CASCADE | |
| created_at | TIMESTAMP | NULL | |

**Unique:** (comment_id, mentioned_user_id)
**Index:** mentioned_user_id

### 2.11 task_attachments

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| workspace_id | BIGINT UNSIGNED | FK → workspaces.id, ON DELETE CASCADE | |
| task_id | BIGINT UNSIGNED | FK → tasks.id, ON DELETE CASCADE, NULL | |
| project_id | BIGINT UNSIGNED | FK → projects.id, ON DELETE CASCADE, NULL | |
| uploaded_by | BIGINT UNSIGNED | FK → users.id, ON DELETE SET NULL | |
| file_name | VARCHAR(255) | NOT NULL | |
| mime | VARCHAR(120) | NOT NULL | |
| size_bytes | BIGINT UNSIGNED | NOT NULL | |
| storage_path | VARCHAR(500) | NOT NULL | |
| created_at | TIMESTAMP | NULL | |
| updated_at | TIMESTAMP | NULL | |

**Index:** workspace_id, task_id, project_id

### 2.12 automation_rules

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| workspace_id | BIGINT UNSIGNED | FK → workspaces.id, ON DELETE CASCADE | |
| project_id | BIGINT UNSIGNED | FK → projects.id, ON DELETE CASCADE, NULL | |
| rid | VARCHAR(100) | NULL | id dari klien (sinkronisasi) |
| name | VARCHAR(150) | NULL | nama aturan |
| trigger_type | VARCHAR(80) | NOT NULL | task_created/status_changed/due_soon/priority_changed/assignee_changed/comment_added/sprint_completed |
| condition_json | TEXT | NULL | kondisi opsional `{projectId?, priority?, type?}` |
| action_json | TEXT | NOT NULL | `{action, value, actionValue?}`; aksi: notify_assignee/notify_whatsapp/notify_client/set_priority_high/set_priority/set_status |
| is_active | TINYINT(1) | DEFAULT 1 | |
| run_count | INT | DEFAULT 0 | jumlah eksekusi berhasil |
| created_by | BIGINT UNSIGNED | FK → users.id, ON DELETE SET NULL | |
| created_at | TIMESTAMP | NULL | |
| updated_at | TIMESTAMP | NULL | |

**Index:** workspace_id, project_id, is_active

### 2.13 sprints

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| workspace_id | BIGINT UNSIGNED | FK → workspaces.id, ON DELETE CASCADE | |
| project_id | BIGINT UNSIGNED | FK → projects.id, ON DELETE CASCADE | |
| rid | VARCHAR(100) | NULL | id dari klien (sinkronisasi) |
| name | VARCHAR(150) | NOT NULL | |
| goal | TEXT | NULL | tujuan sprint |
| start_date | VARCHAR(10) | NULL | YYYY-MM-DD |
| end_date | VARCHAR(10) | NULL | YYYY-MM-DD, tidak boleh sebelum mulai |
| status | VARCHAR(20) | DEFAULT 'planned' | planned/active/completed; hanya satu aktif per proyek |
| created_by | BIGINT UNSIGNED | NULL | |
| created_at | TIMESTAMP | NULL | |
| updated_at | TIMESTAMP | NULL | |
| deleted_at | TIMESTAMP | NULL | soft delete |

**Index:** workspace_id, project_id, rid

### 2.14 saved_filters

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| workspace_id | BIGINT UNSIGNED | FK → workspaces.id, ON DELETE CASCADE | |
| project_id | BIGINT UNSIGNED | FK → projects.id, ON DELETE CASCADE | |
| rid | VARCHAR(100) | NULL | id dari klien (sinkronisasi) |
| name | VARCHAR(150) | NOT NULL | |
| query_json | TEXT | NOT NULL | filter papan/daftar (q, who, prio, type, status, epicId, componentId, fixVersionId, hasPoints, sprintScope, …) |
| is_shared | TINYINT(1) | DEFAULT 0 | dibagikan ke anggota proyek; pribadi hanya pembuat & Manajer |
| view_type | VARCHAR(20) | DEFAULT 'board' | board/list; menentukan tampilan yang dibuka saat filter dipilih |
| swimlane | VARCHAR(30) | NULL | override swimlane papan (none/assignee/priority/epic/label), NULL = pakai pengaturan proyek |
| created_by | BIGINT UNSIGNED | NULL | |
| created_at | TIMESTAMP | NULL | |
| updated_at | TIMESTAMP | NULL | |
| deleted_at | TIMESTAMP | NULL | soft delete |

**Index:** workspace_id, project_id, rid

### 2.15 project_components

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| workspace_id | BIGINT UNSIGNED | FK → workspaces.id, ON DELETE CASCADE | |
| project_id | BIGINT UNSIGNED | FK → projects.id, ON DELETE CASCADE | |
| rid | VARCHAR(100) | NULL | id dari klien (sinkronisasi) |
| name | VARCHAR(120) | NOT NULL | nama komponen |
| description | TEXT | NULL | |
| lead_id | BIGINT UNSIGNED | FK → users.id, ON DELETE SET NULL, NULL | penanggung jawab komponen |
| created_at | TIMESTAMP | NULL | |
| updated_at | TIMESTAMP | NULL | |
| deleted_at | TIMESTAMP | NULL | soft delete |

**Index:** workspace_id, project_id, rid

### 2.16 project_versions

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| workspace_id | BIGINT UNSIGNED | FK → workspaces.id, ON DELETE CASCADE | |
| project_id | BIGINT UNSIGNED | FK → projects.id, ON DELETE CASCADE | |
| rid | VARCHAR(100) | NULL | id dari klien (sinkronisasi) |
| name | VARCHAR(150) | NOT NULL | nama versi/rilis |
| description | TEXT | NULL | |
| status | VARCHAR(20) | DEFAULT 'unreleased' | unreleased/released/archived |
| start_date | VARCHAR(10) | NULL | YYYY-MM-DD |
| release_date | VARCHAR(10) | NULL | YYYY-MM-DD |
| created_at | TIMESTAMP | NULL | |
| updated_at | TIMESTAMP | NULL | |
| deleted_at | TIMESTAMP | NULL | soft delete |

**Index:** workspace_id, project_id, rid

---

## 3. Domain Notifikasi & Sinkronisasi

### 3.1 notifications

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| workspace_id | BIGINT UNSIGNED | FK → workspaces.id, ON DELETE CASCADE | |
| user_id | BIGINT UNSIGNED | FK → users.id, ON DELETE CASCADE | |
| type | VARCHAR(80) | NOT NULL | |
| object_type | VARCHAR(80) | NULL | polymorphic |
| object_id | BIGINT UNSIGNED | NULL | polymorphic |
| message | TEXT | NOT NULL | |
| read_at | TIMESTAMP | NULL | |
| created_at | TIMESTAMP | NULL | |

**Index:** user_id, (user_id, read_at), (object_type, object_id)

### 3.2 workspace_revs (opsional)

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| workspace_id | BIGINT UNSIGNED | PK, FK → workspaces.id, ON DELETE CASCADE | |
| rev | BIGINT UNSIGNED | NOT NULL | |
| updated_at | TIMESTAMP | NULL | |

> **Catatan:** rev bisa disimpan langsung di `workspaces.rev`. Tabel terpisah hanya jika ingin histori.

---

## 4. Domain Modul Bisnis

### 4.1 Time Tracking

#### 4.1.1 time_entries

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| workspace_id | BIGINT UNSIGNED | FK → workspaces.id, ON DELETE CASCADE | |
| task_id | BIGINT UNSIGNED | FK → tasks.id, ON DELETE SET NULL, NULL | |
| project_id | BIGINT UNSIGNED | FK → projects.id, ON DELETE SET NULL, NULL | |
| user_id | BIGINT UNSIGNED | FK → users.id, ON DELETE CASCADE | |
| started_at | TIMESTAMP | NOT NULL | |
| ended_at | TIMESTAMP | NULL | |
| duration_seconds | INT UNSIGNED | DEFAULT 0 | |
| note | TEXT | NULL | |
| hourly_rate_snapshot | DECIMAL(15,2) | NULL | tarif saat dicatat |
| billable | TINYINT(1) | DEFAULT 1 | |
| created_at | TIMESTAMP | NULL | |
| updated_at | TIMESTAMP | NULL | |

**Index:** workspace_id, task_id, project_id, user_id, (workspace_id, user_id, started_at)

#### 4.1.2 workspace_rates

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| workspace_id | BIGINT UNSIGNED | FK → workspaces.id, ON DELETE CASCADE | |
| user_id | BIGINT UNSIGNED | FK → users.id, ON DELETE CASCADE, NULL | NULL = default |
| hourly_rate | DECIMAL(15,2) | NOT NULL | |
| created_at | TIMESTAMP | NULL | |
| updated_at | TIMESTAMP | NULL | |

**Unique:** (workspace_id, user_id)
**Index:** workspace_id

### 4.2 CRM

#### 4.2.1 clients

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| workspace_id | BIGINT UNSIGNED | FK → workspaces.id, ON DELETE CASCADE | |
| company_name | VARCHAR(200) | NOT NULL | |
| contact_name | VARCHAR(150) | NULL | |
| email | VARCHAR(190) | NULL | |
| phone | VARCHAR(40) | NULL | |
| status | ENUM('active','inactive','lead') | DEFAULT 'lead' | |
| total_deal_value | DECIMAL(15,2) | DEFAULT 0 | cache |
| created_by | BIGINT UNSIGNED | FK → users.id, ON DELETE SET NULL | |
| created_at | TIMESTAMP | NULL | |
| updated_at | TIMESTAMP | NULL | |
| deleted_at | TIMESTAMP | NULL | |

**Index:** workspace_id, (workspace_id, status), email

#### 4.2.2 deals

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| workspace_id | BIGINT UNSIGNED | FK → workspaces.id, ON DELETE CASCADE | |
| client_id | BIGINT UNSIGNED | FK → clients.id, ON DELETE CASCADE | |
| title | VARCHAR(200) | NOT NULL | |
| stage | VARCHAR(80) | NOT NULL | |
| value | DECIMAL(15,2) | DEFAULT 0 | |
| status | ENUM('open','won','lost') | DEFAULT 'open' | |
| closed_at | TIMESTAMP | NULL | |
| owner_id | BIGINT UNSIGNED | FK → users.id, ON DELETE SET NULL | |
| created_at | TIMESTAMP | NULL | |
| updated_at | TIMESTAMP | NULL | |

**Index:** workspace_id, client_id, (workspace_id, status), stage

### 4.3 Keuangan

#### 4.3.1 invoices

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| workspace_id | BIGINT UNSIGNED | FK → workspaces.id, ON DELETE CASCADE | |
| client_id | BIGINT UNSIGNED | FK → clients.id, ON DELETE RESTRICT | |
| number | VARCHAR(60) | NOT NULL | unique per workspace |
| issue_date | DATE | NOT NULL | |
| due_date | DATE | NOT NULL | |
| status | ENUM('draft','sent','paid','overdue') | DEFAULT 'draft' | |
| subtotal | DECIMAL(15,2) | DEFAULT 0 | |
| tax | DECIMAL(15,2) | DEFAULT 0 | |
| total | DECIMAL(15,2) | DEFAULT 0 | |
| notes | TEXT | NULL | |
| paid_at | TIMESTAMP | NULL | |
| created_by | BIGINT UNSIGNED | FK → users.id, ON DELETE SET NULL | |
| created_at | TIMESTAMP | NULL | |
| updated_at | TIMESTAMP | NULL | |
| deleted_at | TIMESTAMP | NULL | |

**Unique:** (workspace_id, number)
**Index:** workspace_id, client_id, (workspace_id, status, due_date)

#### 4.3.2 invoice_items

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| invoice_id | BIGINT UNSIGNED | FK → invoices.id, ON DELETE CASCADE | |
| description | VARCHAR(255) | NOT NULL | |
| qty | DECIMAL(12,2) | DEFAULT 1 | |
| unit_price | DECIMAL(15,2) | NOT NULL | |
| amount | DECIMAL(15,2) | NOT NULL | |
| created_at | TIMESTAMP | NULL | |
| updated_at | TIMESTAMP | NULL | |

**Index:** invoice_id

#### 4.3.3 expenses

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| workspace_id | BIGINT UNSIGNED | FK → workspaces.id, ON DELETE CASCADE | |
| project_id | BIGINT UNSIGNED | FK → projects.id, ON DELETE SET NULL, NULL | |
| category | VARCHAR(80) | NOT NULL | |
| amount | DECIMAL(15,2) | NOT NULL | |
| date | DATE | NOT NULL | |
| note | TEXT | NULL | |
| created_by | BIGINT UNSIGNED | FK → users.id, ON DELETE SET NULL | |
| created_at | TIMESTAMP | NULL | |
| updated_at | TIMESTAMP | NULL | |

**Index:** workspace_id, project_id, (workspace_id, date)

#### 4.3.4 budgets

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| workspace_id | BIGINT UNSIGNED | FK → workspaces.id, ON DELETE CASCADE | |
| project_id | BIGINT UNSIGNED | FK → projects.id, ON DELETE CASCADE, NULL | NULL = workspace |
| amount | DECIMAL(15,2) | NOT NULL | |
| period_start | DATE | NOT NULL | |
| period_end | DATE | NOT NULL | |
| created_at | TIMESTAMP | NULL | |
| updated_at | TIMESTAMP | NULL | |

**Index:** workspace_id, project_id

#### 4.3.5 company_profiles

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| workspace_id | BIGINT UNSIGNED | FK → workspaces.id, ON DELETE CASCADE | |
| name | VARCHAR(200) | NOT NULL | |
| address | TEXT | NULL | |
| logo_path | VARCHAR(500) | NULL | |
| tax_id | VARCHAR(80) | NULL | |
| bank_info | TEXT | NULL | |
| created_at | TIMESTAMP | NULL | |
| updated_at | TIMESTAMP | NULL | |

**Unique:** workspace_id (1–1)

#### 4.3.6 invoice_reminders

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| invoice_id | BIGINT UNSIGNED | FK → invoices.id, ON DELETE CASCADE | |
| sent_at | TIMESTAMP | NOT NULL | |
| channel | VARCHAR(40) | NOT NULL | |
| created_at | TIMESTAMP | NULL | |

**Index:** invoice_id

### 4.4 SDM

#### 4.4.1 employees

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| workspace_id | BIGINT UNSIGNED | FK → workspaces.id, ON DELETE CASCADE | |
| user_id | BIGINT UNSIGNED | FK → users.id, ON DELETE SET NULL, NULL | |
| name | VARCHAR(150) | NOT NULL | |
| position | VARCHAR(120) | NULL | |
| department | VARCHAR(120) | NULL | |
| join_date | DATE | NULL | |
| status | ENUM('active','inactive') | DEFAULT 'active' | |
| created_at | TIMESTAMP | NULL | |
| updated_at | TIMESTAMP | NULL | |

**Index:** workspace_id, user_id

#### 4.4.2 leave_requests

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| workspace_id | BIGINT UNSIGNED | FK → workspaces.id, ON DELETE CASCADE | |
| employee_id | BIGINT UNSIGNED | FK → employees.id, ON DELETE CASCADE | |
| type | VARCHAR(80) | NOT NULL | |
| start_date | DATE | NOT NULL | |
| end_date | DATE | NOT NULL | |
| reason | TEXT | NULL | |
| status | ENUM('pending','approved','rejected') | DEFAULT 'pending' | |
| approved_by | BIGINT UNSIGNED | FK → users.id, ON DELETE SET NULL | |
| created_at | TIMESTAMP | NULL | |
| updated_at | TIMESTAMP | NULL | |

**Index:** workspace_id, employee_id, (workspace_id, status)

---

## 5. Domain Modul & Paket

### 5.1 modules

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| code | VARCHAR(40) | UNIQUE, NOT NULL | time_tracking/crm/finance/hr |
| name | VARCHAR(120) | NOT NULL | |
| description | TEXT | NULL | |
| is_active | TINYINT(1) | DEFAULT 1 | |
| created_at | TIMESTAMP | NULL | |
| updated_at | TIMESTAMP | NULL | |

### 5.2 plan_modules

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| plan_id | BIGINT UNSIGNED | FK → plans.id, ON DELETE CASCADE | PK komposit |
| module_id | BIGINT UNSIGNED | FK → modules.id, ON DELETE CASCADE | PK komposit |

**PK:** (plan_id, module_id)

### 5.3 workspace_modules

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| workspace_id | BIGINT UNSIGNED | FK → workspaces.id, ON DELETE CASCADE | |
| module_id | BIGINT UNSIGNED | FK → modules.id, ON DELETE CASCADE | |
| enabled_at | TIMESTAMP | NULL | |
| enabled_by | BIGINT UNSIGNED | FK → users.id, ON DELETE SET NULL | |
| created_at | TIMESTAMP | NULL | |
| updated_at | TIMESTAMP | NULL | |

**Unique:** (workspace_id, module_id)
**Index:** workspace_id, module_id

---

## 6. Domain Penagihan & Pembayaran

### 6.1 billing_orders

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| workspace_id | BIGINT UNSIGNED | FK → workspaces.id, ON DELETE CASCADE | |
| plan_id | BIGINT UNSIGNED | FK → plans.id, ON DELETE RESTRICT | |
| billing_cycle | ENUM('monthly','yearly') | NOT NULL | |
| months | INT UNSIGNED | NOT NULL | |
| base_amount | DECIMAL(15,2) | NOT NULL | |
| unique_code | SMALLINT UNSIGNED | NOT NULL | 1–999 |
| total_amount | DECIMAL(15,2) | NOT NULL | |
| status | ENUM('pending','approved','rejected','expired') | DEFAULT 'pending' | |
| expires_at | TIMESTAMP | NOT NULL | 48 jam |
| created_by | BIGINT UNSIGNED | FK → users.id, ON DELETE SET NULL | |
| created_at | TIMESTAMP | NULL | |
| updated_at | TIMESTAMP | NULL | |

**Index:** workspace_id, plan_id, (workspace_id, status), expires_at

### 6.2 payment_proofs

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| order_id | BIGINT UNSIGNED | FK → billing_orders.id, ON DELETE CASCADE, UNIQUE | 1–1 |
| file_path | VARCHAR(500) | NOT NULL | |
| mime | VARCHAR(80) | NOT NULL | |
| size_bytes | BIGINT UNSIGNED | NOT NULL | |
| uploaded_by | BIGINT UNSIGNED | FK → users.id, ON DELETE SET NULL | |
| verified_by | BIGINT UNSIGNED | FK → users.id, ON DELETE SET NULL | |
| verified_at | TIMESTAMP | NULL | |
| rejection_reason | TEXT | NULL | |
| created_at | TIMESTAMP | NULL | |
| updated_at | TIMESTAMP | NULL | |

**Unique:** order_id
**Index:** verified_by

### 6.3 payment_settings

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| qris_image_path | VARCHAR(500) | NULL | |
| merchant_name | VARCHAR(150) | NULL | |
| instructions | TEXT | NULL | |
| unique_code_enabled | TINYINT(1) | DEFAULT 1 | |
| created_at | TIMESTAMP | NULL | |
| updated_at | TIMESTAMP | NULL | |

> **Singleton:** satu baris.

### 6.4 payment_bank_accounts

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| payment_settings_id | BIGINT UNSIGNED | FK → payment_settings.id, ON DELETE CASCADE | |
| bank_name | VARCHAR(120) | NOT NULL | |
| account_number | VARCHAR(80) | NOT NULL | |
| account_holder | VARCHAR(150) | NOT NULL | |
| position | INT UNSIGNED | DEFAULT 0 | |
| created_at | TIMESTAMP | NULL | |
| updated_at | TIMESTAMP | NULL | |

**Index:** payment_settings_id

### 6.5 plan_price_history (opsional)

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| plan_id | BIGINT UNSIGNED | FK → plans.id, ON DELETE CASCADE | |
| changed_by | BIGINT UNSIGNED | FK → users.id, ON DELETE SET NULL | |
| old_json | JSON | NULL | |
| new_json | JSON | NOT NULL | |
| created_at | TIMESTAMP | NULL | |

**Index:** plan_id

---

## 7. Domain Integrasi & Sistem

### 7.1 webhook_endpoints

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| workspace_id | BIGINT UNSIGNED | FK → workspaces.id, ON DELETE CASCADE | |
| url | VARCHAR(500) | NOT NULL | |
| secret | VARCHAR(255) | NULL | |
| is_active | TINYINT(1) | DEFAULT 1 | |
| created_by | BIGINT UNSIGNED | FK → users.id, ON DELETE SET NULL | |
| created_at | TIMESTAMP | NULL | |
| updated_at | TIMESTAMP | NULL | |

**Index:** workspace_id, is_active

### 7.2 webhook_deliveries

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| endpoint_id | BIGINT UNSIGNED | FK → webhook_endpoints.id, ON DELETE CASCADE | |
| payload_json | JSON | NOT NULL | |
| response_status | INT | NULL | |
| sent_at | TIMESTAMP | NOT NULL | |
| created_at | TIMESTAMP | NULL | |

**Index:** endpoint_id

### 7.3 integration_logs

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| workspace_id | BIGINT UNSIGNED | FK → workspaces.id, ON DELETE CASCADE | |
| provider | ENUM('whatsapp','ai','smtp','google') | NOT NULL | |
| status | VARCHAR(40) | NOT NULL | |
| message | TEXT | NULL | |
| created_at | TIMESTAMP | NULL | |

**Index:** workspace_id, (workspace_id, provider)

### 7.4 audit_logs

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AI | |
| workspace_id | BIGINT UNSIGNED | FK → workspaces.id, ON DELETE SET NULL, NULL | |
| actor_id | BIGINT UNSIGNED | FK → users.id, ON DELETE SET NULL, NULL | |
| action | VARCHAR(120) | NOT NULL | |
| object_type | VARCHAR(80) | NULL | |
| object_id | BIGINT UNSIGNED | NULL | |
| meta_json | JSON | NULL | |
| created_at | TIMESTAMP | NULL | |

**Index:** workspace_id, actor_id, (object_type, object_id)

### 7.5 system_settings

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| key | VARCHAR(120) | PK | |
| value_json | JSON | NULL | |
| updated_by | BIGINT UNSIGNED | FK → users.id, ON DELETE SET NULL | |
| updated_at | TIMESTAMP | NULL | |
