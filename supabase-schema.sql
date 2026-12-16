-- ============================================================
--  이지인북 (이지쌤 인문고전 북클럽) · Supabase schema
--  모든 접근은 SECURITY DEFINER 함수(RPC)로만 이루어집니다.
--  anon 키는 공개되지만 테이블 직접 접근 권한은 없습니다.
-- ============================================================

create extension if not exists pgcrypto;

-- ---------- tables ----------
create table if not exists public.teachers (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  code_hash   text not null,
  salt        text not null,
  bio         text default '',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index if not exists teachers_name_key on public.teachers (lower(name));

create table if not exists public.classes (
  id          uuid primary key default gen_random_uuid(),
  teacher_id  uuid not null references public.teachers(id) on delete cascade,
  name        text not null,
  join_code   text not null unique,
  description text default '',
  schedule    text default '',
  created_at  timestamptz not null default now()
);
create index if not exists classes_teacher_idx on public.classes(teacher_id);

create table if not exists public.students (
  id         uuid primary key default gen_random_uuid(),
  class_id   uuid not null references public.classes(id) on delete cascade,
  name       text not null,
  created_at timestamptz not null default now(),
  unique (class_id, name)
);
create index if not exists students_class_idx on public.students(class_id);

-- 공용 커리큘럼 허브: 도서 목록
create table if not exists public.books (
  id         uuid primary key default gen_random_uuid(),
  stage      text not null,
  seq        int,
  title      text not null,
  author     text default '',
  publisher  text default '',
  pages      int,
  genre      text default '',
  note       text default '',
  cover_url  text default '',
  link       text default '',
  isbn       text default '',
  source     text default 'sheet',
  created_by uuid references public.teachers(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists books_stage_idx on public.books(stage, seq);

-- 공용 수업 자료 (링크/파일/메모)
create table if not exists public.materials (
  id         uuid primary key default gen_random_uuid(),
  book_id    uuid references public.books(id) on delete cascade,
  class_id   uuid references public.classes(id) on delete cascade,
  teacher_id uuid references public.teachers(id) on delete set null,
  title      text not null,
  kind       text not null default 'link' check (kind in ('link','file','note')),
  url        text default '',
  body       text default '',
  created_at timestamptz not null default now()
);
create index if not exists materials_book_idx on public.materials(book_id);

-- 공용 퀴즈 템플릿
create table if not exists public.quizzes (
  id         uuid primary key default gen_random_uuid(),
  teacher_id uuid references public.teachers(id) on delete set null,
  book_id    uuid references public.books(id) on delete set null,
  title      text not null,
  questions  jsonb not null default '[]'::jsonb,
  is_shared  boolean not null default true,
  created_at timestamptz not null default now()
);

-- 실시간 퀴즈 진행
create table if not exists public.quiz_sessions (
  id            uuid primary key default gen_random_uuid(),
  class_id      uuid not null references public.classes(id) on delete cascade,
  teacher_id    uuid not null references public.teachers(id) on delete cascade,
  quiz_id       uuid references public.quizzes(id) on delete set null,
  title         text not null,
  questions     jsonb not null default '[]'::jsonb,
  status        text not null default 'waiting' check (status in ('waiting','running','ended')),
  current_index int not null default 0,
  reveal        boolean not null default false,
  created_at    timestamptz not null default now(),
  started_at    timestamptz,
  ended_at      timestamptz
);
create index if not exists quiz_sessions_class_idx on public.quiz_sessions(class_id, created_at desc);

create table if not exists public.quiz_players (
  id         uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.quiz_sessions(id) on delete cascade,
  name       text not null,
  score      int not null default 0,
  joined_at  timestamptz not null default now(),
  last_seen  timestamptz not null default now(),
  unique (session_id, name)
);

create table if not exists public.quiz_answers (
  id          uuid primary key default gen_random_uuid(),
  session_id  uuid not null references public.quiz_sessions(id) on delete cascade,
  player_id   uuid not null references public.quiz_players(id) on delete cascade,
  q_index     int not null,
  choice      int not null,
  is_correct  boolean not null default false,
  answered_at timestamptz not null default now(),
  unique (session_id, player_id, q_index)
);
create index if not exists quiz_answers_session_idx on public.quiz_answers(session_id, q_index);

-- 아이들 질문 & 글쓰기 (교사 코멘트 없음)
create table if not exists public.writings (
  id           uuid primary key default gen_random_uuid(),
  class_id     uuid not null references public.classes(id) on delete cascade,
  book_id      uuid references public.books(id) on delete set null,
  book_title   text default '',
  student_name text not null,
  kind         text not null default '질문' check (kind in ('질문','글쓰기')),
  round        text default '',
  page         text default '',
  content      text not null,
  session_date date,
  source       text default 'app',
  created_at   timestamptz not null default now()
);
create index if not exists writings_class_idx on public.writings(class_id, created_at desc);
create index if not exists writings_book_idx on public.writings(book_id);

-- ---------- RLS: 직접 접근 전면 차단 ----------
alter table public.teachers      enable row level security;
alter table public.classes       enable row level security;
alter table public.students      enable row level security;
alter table public.books         enable row level security;
alter table public.materials     enable row level security;
alter table public.quizzes       enable row level security;
alter table public.quiz_sessions enable row level security;
alter table public.quiz_players  enable row level security;
alter table public.quiz_answers  enable row level security;
alter table public.writings      enable row level security;

revoke all on public.teachers, public.classes, public.students, public.books,
             public.materials, public.quizzes, public.quiz_sessions,
             public.quiz_players, public.quiz_answers, public.writings
  from anon, authenticated;

-- ---------- helpers ----------
create or replace function public._new_code()
returns text language sql volatile as $$
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
          (floor(random()*32))::int + 1, 1), '')
  from generate_series(1,6)
$$;

create or replace function public._hash(p_salt text, p_code text)
returns text language sql immutable
set search_path = extensions, public as $$
  select encode(digest(p_salt || ':' || p_code, 'sha256'), 'hex')
$$;

create or replace function public.t_check(p_name text, p_code text)
returns public.teachers
language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers;
begin
  if coalesce(trim(p_name),'') = '' or coalesce(p_code,'') = '' then
    raise exception '선생님 이름과 코드를 입력해 주세요.' using errcode = 'P0001';
  end if;
  select * into t from public.teachers where lower(name) = lower(trim(p_name));
  if t.id is null then
    raise exception '등록된 선생님을 찾을 수 없습니다.' using errcode = 'P0001';
  end if;
  if t.code_hash <> public._hash(t.salt, p_code) then
    raise exception '선생님 코드가 맞지 않습니다.' using errcode = 'P0001';
  end if;
  return t;
end $$;

create or replace function public._class_by_code(p_code text)
returns public.classes
language plpgsql security definer
set search_path = public as $$
declare c public.classes;
begin
  select * into c from public.classes where join_code = upper(trim(coalesce(p_code,'')));
  if c.id is null then
    raise exception '반 코드를 찾을 수 없습니다. 선생님께 코드를 다시 확인해 주세요.' using errcode = 'P0001';
  end if;
  return c;
end $$;

-- ---------- 선생님 ----------
create or replace function public.teacher_register(p_name text, p_code text)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; s text;
begin
  if length(trim(coalesce(p_name,''))) < 2 then
    raise exception '선생님 이름을 2자 이상 입력해 주세요.' using errcode = 'P0001';
  end if;
  if length(coalesce(p_code,'')) < 6 then
    raise exception '선생님 코드는 6자 이상으로 정해 주세요.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.teachers where lower(name) = lower(trim(p_name))) then
    raise exception '같은 이름의 선생님이 이미 있습니다. 다른 이름을 쓰거나 코드로 로그인해 주세요.' using errcode = 'P0001';
  end if;
  s := encode(gen_random_bytes(8), 'hex');
  insert into public.teachers (name, code_hash, salt)
  values (trim(p_name), public._hash(s, p_code), s)
  returning * into t;
  return json_build_object('id', t.id, 'name', t.name);
end $$;

create or replace function public.teacher_login(p_name text, p_code text)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  return json_build_object('id', t.id, 'name', t.name, 'bio', t.bio, 'created_at', t.created_at);
end $$;

create or replace function public.teacher_update(p_name text, p_code text, p_new_name text, p_bio text)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  update public.teachers
     set name = coalesce(nullif(trim(p_new_name),''), name),
         bio  = coalesce(p_bio, bio),
         updated_at = now()
   where id = t.id;
  select * into t from public.teachers where id = t.id;
  return json_build_object('id', t.id, 'name', t.name, 'bio', t.bio);
end $$;

create or replace function public.teacher_change_code(p_name text, p_code text, p_new_code text)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; s text;
begin
  t := public.t_check(p_name, p_code);
  if length(coalesce(p_new_code,'')) < 6 then
    raise exception '새 코드는 6자 이상으로 정해 주세요.' using errcode = 'P0001';
  end if;
  s := encode(gen_random_bytes(8), 'hex');
  update public.teachers set code_hash = public._hash(s, p_new_code), salt = s, updated_at = now()
   where id = t.id;
  return json_build_object('ok', true);
end $$;

-- ---------- 반 ----------
create or replace function public.class_list(p_name text, p_code text)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  return coalesce((
    select json_agg(x order by x.created_at)
    from (
      select c.id, c.name, c.join_code, c.description, c.schedule, c.created_at,
             (select count(*) from public.students s where s.class_id = c.id) as student_count,
             (select count(*) from public.writings w where w.class_id = c.id) as writing_count,
             (select count(*) from public.quiz_sessions q where q.class_id = c.id) as quiz_count
        from public.classes c
       where c.teacher_id = t.id
    ) x), '[]'::json);
end $$;

create or replace function public.class_create(p_name text, p_code text, p_class_name text,
                                               p_description text default '', p_schedule text default '')
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; c public.classes; code text; i int := 0;
begin
  t := public.t_check(p_name, p_code);
  if length(trim(coalesce(p_class_name,''))) < 1 then
    raise exception '반 이름을 입력해 주세요.' using errcode = 'P0001';
  end if;
  loop
    code := public._new_code();
    exit when not exists (select 1 from public.classes where join_code = code);
    i := i + 1;
    if i > 30 then raise exception '반 코드를 만들 수 없습니다. 다시 시도해 주세요.'; end if;
  end loop;
  insert into public.classes (teacher_id, name, join_code, description, schedule)
  values (t.id, trim(p_class_name), code, coalesce(p_description,''), coalesce(p_schedule,''))
  returning * into c;
  return json_build_object('id', c.id, 'name', c.name, 'join_code', c.join_code);
end $$;

create or replace function public.class_update(p_name text, p_code text, p_class_id uuid,
                                               p_class_name text, p_description text, p_schedule text)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; c public.classes;
begin
  t := public.t_check(p_name, p_code);
  update public.classes
     set name = coalesce(nullif(trim(p_class_name),''), name),
         description = coalesce(p_description, description),
         schedule = coalesce(p_schedule, schedule)
   where id = p_class_id and teacher_id = t.id
  returning * into c;
  if c.id is null then raise exception '반을 찾을 수 없습니다.' using errcode='P0001'; end if;
  return json_build_object('id', c.id, 'name', c.name, 'join_code', c.join_code);
end $$;

create or replace function public.class_new_code(p_name text, p_code text, p_class_id uuid)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; code text; i int := 0;
begin
  t := public.t_check(p_name, p_code);
  if not exists (select 1 from public.classes where id = p_class_id and teacher_id = t.id) then
    raise exception '반을 찾을 수 없습니다.' using errcode='P0001';
  end if;
  loop
    code := public._new_code();
    exit when not exists (select 1 from public.classes where join_code = code);
    i := i + 1;
    if i > 30 then raise exception '코드를 만들 수 없습니다.'; end if;
  end loop;
  update public.classes set join_code = code where id = p_class_id;
  return json_build_object('join_code', code);
end $$;

-- 반 코드 직접 정하기 (빈 값이면 랜덤 6자)
create or replace function public.class_set_code(p_name text, p_code text, p_class_id uuid, p_new_code text)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; code text; i int := 0;
begin
  t := public.t_check(p_name, p_code);
  if not exists (select 1 from public.classes where id = p_class_id and teacher_id = t.id) then
    raise exception '반을 찾을 수 없습니다.' using errcode='P0001';
  end if;
  code := upper(regexp_replace(coalesce(p_new_code,''), '[^a-zA-Z0-9]', '', 'g'));
  if code = '' then
    loop
      code := public._new_code();
      exit when not exists (select 1 from public.classes where join_code = code);
      i := i + 1;
      if i > 30 then raise exception '코드를 만들 수 없습니다.'; end if;
    end loop;
  end if;
  if code !~ '^[A-Z0-9]{4,12}$' then
    raise exception '반 코드는 영문·숫자 4~12자로 정해 주세요.' using errcode='P0001';
  end if;
  if exists (select 1 from public.classes where join_code = code and id <> p_class_id) then
    raise exception '이미 다른 반이 쓰는 코드예요. 다른 코드로 정해 주세요.' using errcode='P0001';
  end if;
  update public.classes set join_code = code where id = p_class_id;
  return json_build_object('join_code', code);
end $$;

create or replace function public.class_delete(p_name text, p_code text, p_class_id uuid)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  delete from public.classes where id = p_class_id and teacher_id = t.id;
  if not found then raise exception '반을 찾을 수 없습니다.' using errcode='P0001'; end if;
  return json_build_object('ok', true);
end $$;

-- 명단
create or replace function public.class_roster(p_name text, p_code text, p_class_id uuid)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  if not exists (select 1 from public.classes where id = p_class_id and teacher_id = t.id) then
    raise exception '반을 찾을 수 없습니다.' using errcode='P0001';
  end if;
  return coalesce((
    select json_agg(json_build_object(
      'id', s.id, 'name', s.name, 'created_at', s.created_at,
      'writing_count', (select count(*) from public.writings w
                         where w.class_id = s.class_id and w.student_name = s.name)
    ) order by s.name)
    from public.students s where s.class_id = p_class_id), '[]'::json);
end $$;

create or replace function public.student_add(p_name text, p_code text, p_class_id uuid, p_student text)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; s public.students;
begin
  t := public.t_check(p_name, p_code);
  if not exists (select 1 from public.classes where id = p_class_id and teacher_id = t.id) then
    raise exception '반을 찾을 수 없습니다.' using errcode='P0001';
  end if;
  insert into public.students (class_id, name) values (p_class_id, trim(p_student))
  on conflict (class_id, name) do update set name = excluded.name
  returning * into s;
  return json_build_object('id', s.id, 'name', s.name);
end $$;

create or replace function public.student_remove(p_name text, p_code text, p_student_id uuid)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  delete from public.students s
   using public.classes c
   where s.id = p_student_id and c.id = s.class_id and c.teacher_id = t.id;
  if not found then raise exception '학생을 찾을 수 없습니다.' using errcode='P0001'; end if;
  return json_build_object('ok', true);
end $$;

-- ---------- 도서 목록 (공용 허브) ----------
create or replace function public.catalog(p_name text, p_code text)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  return coalesce((
    select json_agg(json_build_object(
      'id', b.id, 'stage', b.stage, 'seq', b.seq, 'title', b.title, 'author', b.author,
      'publisher', b.publisher, 'pages', b.pages, 'genre', b.genre, 'note', b.note,
      'cover_url', b.cover_url, 'link', b.link, 'isbn', b.isbn, 'source', b.source,
      'material_count', (select count(*) from public.materials m where m.book_id = b.id),
      'writing_count', (select count(*) from public.writings w where w.book_id = b.id)
    ) order by b.stage, b.seq nulls last, b.title)
    from public.books b), '[]'::json);
end $$;

create or replace function public.book_detail(p_name text, p_code text, p_book_id uuid)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  return (
    select json_build_object(
      'book', to_jsonb(b),
      'materials', coalesce((select json_agg(json_build_object(
          'id', m.id, 'title', m.title, 'kind', m.kind, 'url', m.url, 'body', m.body,
          'created_at', m.created_at, 'mine', (m.teacher_id = t.id)
        ) order by m.created_at desc) from public.materials m where m.book_id = b.id), '[]'::json)
    )
    from public.books b where b.id = p_book_id);
end $$;

create or replace function public.material_add(p_name text, p_code text, p_book_id uuid,
    p_title text, p_kind text, p_url text default '', p_body text default '')
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; m public.materials;
begin
  t := public.t_check(p_name, p_code);
  if length(trim(coalesce(p_title,''))) < 1 then
    raise exception '자료 이름을 입력해 주세요.' using errcode='P0001';
  end if;
  insert into public.materials (book_id, teacher_id, title, kind, url, body)
  values (p_book_id, t.id, trim(p_title), coalesce(nullif(p_kind,''),'link'), coalesce(p_url,''), coalesce(p_body,''))
  returning * into m;
  return json_build_object('id', m.id, 'title', m.title);
end $$;

create or replace function public.material_delete(p_name text, p_code text, p_material_id uuid)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  delete from public.materials where id = p_material_id and teacher_id = t.id;
  if not found then raise exception '자료를 찾을 수 없습니다. (내가 올린 자료만 지울 수 있어요)' using errcode='P0001'; end if;
  return json_build_object('ok', true);
end $$;

-- ---------- 글쓰기 (선생님 화면) ----------
create or replace function public.class_writings(p_name text, p_code text, p_class_id uuid,
    p_book_id uuid default null, p_student text default null, p_kind text default null,
    p_from date default null, p_to date default null, p_limit int default 500)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  if not exists (select 1 from public.classes where id = p_class_id and teacher_id = t.id) then
    raise exception '반을 찾을 수 없습니다.' using errcode='P0001';
  end if;
  return coalesce((
    select json_agg(json_build_object(
      'id', w.id, 'student_name', w.student_name, 'kind', w.kind, 'round', w.round,
      'page', w.page, 'content', w.content, 'session_date', w.session_date,
      'created_at', w.created_at, 'source', w.source,
      'book_id', w.book_id, 'book_title', coalesce(nullif(w.book_title,''), b.title, ''),
      'cover_url', b.cover_url
    ) order by coalesce(w.session_date, w.created_at::date) desc, w.created_at desc)
    from public.writings w left join public.books b on b.id = w.book_id
    where w.class_id = p_class_id
      and (p_book_id is null or w.book_id = p_book_id)
      and (p_student is null or w.student_name = p_student)
      and (p_kind is null or w.kind = p_kind)
      and (p_from is null or coalesce(w.session_date, w.created_at::date) >= p_from)
      and (p_to is null or coalesce(w.session_date, w.created_at::date) <= p_to)
    limit least(coalesce(p_limit,500), 2000)), '[]'::json);
end $$;

create or replace function public.writing_delete(p_name text, p_code text, p_writing_id uuid)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  delete from public.writings w using public.classes c
   where w.id = p_writing_id and c.id = w.class_id and c.teacher_id = t.id;
  if not found then raise exception '글을 찾을 수 없습니다.' using errcode='P0001'; end if;
  return json_build_object('ok', true);
end $$;

-- 연간 문집 데이터
create or replace function public.anthology(p_name text, p_code text, p_class_id uuid,
    p_from date default null, p_to date default null, p_book_id uuid default null, p_student text default null)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; c public.classes;
begin
  t := public.t_check(p_name, p_code);
  select * into c from public.classes where id = p_class_id and teacher_id = t.id;
  if c.id is null then raise exception '반을 찾을 수 없습니다.' using errcode='P0001'; end if;
  return json_build_object(
    'class', json_build_object('id', c.id, 'name', c.name, 'description', c.description, 'schedule', c.schedule),
    'teacher', t.name,
    'from', p_from, 'to', p_to,
    'count', (select count(*) from public.writings w where w.class_id = c.id
               and (p_book_id is null or w.book_id = p_book_id)
               and (p_student is null or w.student_name = p_student)
               and (p_from is null or coalesce(w.session_date, w.created_at::date) >= p_from)
               and (p_to is null or coalesce(w.session_date, w.created_at::date) <= p_to)),
    'students', coalesce((select json_agg(x order by x.name) from (
        select w.student_name as name, count(*) as n,
               min(coalesce(w.session_date, w.created_at::date)) as first_date,
               max(coalesce(w.session_date, w.created_at::date)) as last_date
          from public.writings w where w.class_id = c.id
           and (p_book_id is null or w.book_id = p_book_id)
           and (p_student is null or w.student_name = p_student)
           and (p_from is null or coalesce(w.session_date, w.created_at::date) >= p_from)
           and (p_to is null or coalesce(w.session_date, w.created_at::date) <= p_to)
         group by w.student_name) x), '[]'::json),
    'entries', coalesce((select json_agg(e order by e.book_title, e.student_name, e.d) from (
        select w.id, w.student_name, w.kind, w.round, w.page, w.content,
               coalesce(nullif(w.book_title,''), b.title, '') as book_title,
               b.author, b.publisher, b.cover_url, b.stage,
               coalesce(w.session_date, w.created_at::date) as d
          from public.writings w left join public.books b on b.id = w.book_id
         where w.class_id = c.id
           and (p_book_id is null or w.book_id = p_book_id)
           and (p_student is null or w.student_name = p_student)
           and (p_from is null or coalesce(w.session_date, w.created_at::date) >= p_from)
           and (p_to is null or coalesce(w.session_date, w.created_at::date) <= p_to)) e), '[]'::json)
  );
end $$;

-- ---------- 학생 화면 ----------
create or replace function public.student_join(p_code text, p_name text)
returns json language plpgsql security definer
set search_path = public as $$
declare c public.classes; t public.teachers;
begin
  c := public._class_by_code(p_code);
  if length(trim(coalesce(p_name,''))) < 1 then
    raise exception '이름을 입력해 주세요.' using errcode='P0001';
  end if;
  insert into public.students (class_id, name) values (c.id, trim(p_name))
  on conflict (class_id, name) do nothing;
  select * into t from public.teachers where id = c.teacher_id;
  return json_build_object(
    'class_id', c.id, 'class_name', c.name, 'description', c.description,
    'schedule', c.schedule, 'teacher_name', t.name,
    'writing_count', (select count(*) from public.writings w where w.class_id = c.id),
    'students', coalesce((select json_agg(s.name order by s.name) from public.students s where s.class_id = c.id), '[]'::json)
  );
end $$;

create or replace function public.student_feed(p_code text, p_name text, p_limit int default 100)
returns json language plpgsql security definer
set search_path = public as $$
declare c public.classes;
begin
  c := public._class_by_code(p_code);
  -- 프라이버시: 학생에게는 자기 글만 내려줍니다.
  return coalesce((
    select json_agg(json_build_object(
      'id', w.id, 'student_name', w.student_name, 'kind', w.kind, 'round', w.round,
      'page', w.page, 'content', w.content, 'session_date', w.session_date, 'created_at', w.created_at,
      'book_title', coalesce(nullif(w.book_title,''), b.title, ''), 'cover_url', b.cover_url,
      'book_id', w.book_id, 'mine', true
    ) order by coalesce(w.session_date, w.created_at::date) desc, w.created_at desc)
    from public.writings w left join public.books b on b.id = w.book_id
    where w.class_id = c.id and w.student_name = trim(p_name)
    limit least(coalesce(p_limit,100), 300)), '[]'::json);
end $$;

-- 학생: 내 질문·글 (수정·삭제용)
create or replace function public.my_writings(p_code text, p_name text)
returns json language plpgsql security definer
set search_path = public as $$
declare c public.classes;
begin
  c := public._class_by_code(p_code);
  return coalesce((
    select json_agg(json_build_object(
      'id', w.id, 'student_name', w.student_name, 'kind', w.kind, 'round', w.round,
      'page', w.page, 'content', w.content, 'session_date', w.session_date, 'created_at', w.created_at,
      'book_title', coalesce(nullif(w.book_title,''), b.title, ''), 'cover_url', b.cover_url,
      'book_id', w.book_id, 'mine', true
    ) order by coalesce(w.session_date, w.created_at::date) asc, w.created_at asc)
    from public.writings w left join public.books b on b.id = w.book_id
    where w.class_id = c.id and w.student_name = trim(p_name)
    limit 1000), '[]'::json);
end $$;

create or replace function public.student_submit(p_code text, p_name text, p_book_id uuid,
    p_kind text, p_content text, p_round text default '', p_page text default '',
    p_session_date date default null, p_book_title text default '')
returns json language plpgsql security definer
set search_path = public as $$
declare c public.classes; w public.writings; bt text;
begin
  c := public._class_by_code(p_code);
  if length(trim(coalesce(p_content,''))) < 1 then
    raise exception '내용을 입력해 주세요.' using errcode='P0001';
  end if;
  select title into bt from public.books where id = p_book_id;
  insert into public.writings (class_id, book_id, book_title, student_name, kind, round, page, content, session_date, source)
  values (c.id, p_book_id, coalesce(bt, nullif(p_book_title,''), ''),
          trim(p_name), coalesce(nullif(p_kind,''),'질문'), coalesce(p_round,''), coalesce(p_page,''),
          trim(p_content), coalesce(p_session_date, current_date), 'app')
  returning * into w;
  return json_build_object('id', w.id, 'created_at', w.created_at);
end $$;

create or replace function public.student_delete(p_code text, p_name text, p_writing_id uuid)
returns json language plpgsql security definer
set search_path = public as $$
declare c public.classes;
begin
  c := public._class_by_code(p_code);
  delete from public.writings
   where id = p_writing_id and class_id = c.id and student_name = trim(p_name);
  if not found then raise exception '내가 쓴 글만 지울 수 있어요.' using errcode='P0001'; end if;
  return json_build_object('ok', true);
end $$;

create or replace function public.student_books(p_code text, p_name text)
returns json language plpgsql security definer
set search_path = public as $$
declare c public.classes;
begin
  c := public._class_by_code(p_code);
  return coalesce((
    select json_agg(json_build_object(
      'id', b.id, 'title', b.title, 'author', b.author, 'publisher', b.publisher,
      'pages', b.pages, 'genre', b.genre,
      'cover_url', b.cover_url, 'stage', b.stage,
      'class_count', (select count(*) from public.writings w where w.class_id = c.id and w.book_id = b.id)
    ) order by (select count(*) from public.writings w where w.class_id = c.id and w.book_id = b.id) desc, b.title)
    from public.books b), '[]'::json);
end $$;

-- 반별 읽은 책 목록
create table if not exists public.class_books (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  book_id uuid references public.books(id) on delete set null,
  title text not null default '',
  seq int,
  read_on date,
  note text not null default '',
  created_at timestamptz not null default now()
);
alter table public.class_books enable row level security;
revoke all on public.class_books from anon, authenticated;
create index if not exists class_books_class_idx on public.class_books (class_id, seq);

create or replace function public.class_books_list(p_name text, p_code text, p_class_id uuid)
returns json language plpgsql security definer
set search_path = public as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  if not exists (select 1 from public.classes where id = p_class_id and teacher_id = t.id) then
    raise exception '반을 찾을 수 없습니다.' using errcode='P0001';
  end if;
  if not exists (select 1 from public.class_books where class_id = p_class_id) then
    return coalesce((
      select json_agg(json_build_object(
        'id', b.id, 'seq', x.seq, 'read_on', x.first_date, 'note', '',
        'book_id', b.id, 'title', b.title, 'author', b.author, 'publisher', b.publisher,
        'pages', b.pages, 'genre', b.genre, 'cover_url', b.cover_url, 'stage', b.stage
      ) order by x.first_date nulls last, b.title)
      from (
        select w.book_id, min(coalesce(w.session_date, w.created_at::date)) as first_date,
               row_number() over (order by min(coalesce(w.session_date, w.created_at::date))) as seq
          from public.writings w
         where w.class_id = p_class_id and w.book_id is not null
         group by w.book_id) x
      join public.books b on b.id = x.book_id), '[]'::json);
  end if;
  return coalesce((
    select json_agg(json_build_object(
      'id', cb.id, 'seq', cb.seq, 'read_on', cb.read_on, 'note', cb.note,
      'book_id', coalesce(cb.book_id, b.id), 'title', coalesce(nullif(b.title,''), cb.title),
      'author', b.author, 'publisher', b.publisher, 'pages', b.pages, 'genre', b.genre,
      'cover_url', b.cover_url, 'stage', b.stage
    ) order by cb.seq nulls last, cb.read_on nulls last, cb.title)
    from public.class_books cb left join public.books b on b.id = cb.book_id
    where cb.class_id = p_class_id), '[]'::json);
end $$;

-- 학생: 책 기본 정보 (교사 메모·수업 자료는 내보내지 않음)
create or replace function public.student_book(p_code text, p_book_id uuid)
returns json language plpgsql security definer
set search_path = public as $$
declare c public.classes;
begin
  c := public._class_by_code(p_code);
  return (
    select json_build_object(
      'id', b.id, 'title', b.title, 'author', b.author, 'publisher', b.publisher,
      'genre', b.genre, 'pages', b.pages, 'stage', b.stage, 'cover_url', b.cover_url,
      'class_count', (select count(*) from public.writings w where w.class_id = c.id and w.book_id = b.id),
      'class_readers', (select count(distinct w.student_name) from public.writings w where w.class_id = c.id and w.book_id = b.id)
    )
    from public.books b where b.id = p_book_id);
end $$;

-- 학생: 우리 반 퀴즈 목록
create or replace function public.student_quiz_list(p_code text)
returns json language plpgsql security definer
set search_path = public as $$
declare c public.classes;
begin
  c := public._class_by_code(p_code);
  return coalesce((
    select json_agg(json_build_object(
      'id', x.id, 'title', x.title, 'status', x.status,
      'created_at', x.created_at, 'started_at', x.started_at, 'ended_at', x.ended_at,
      'question_count', x.question_count, 'players', x.players
    ) order by x.created_at desc)
    from (
      select s.id, s.title, s.status, s.created_at, s.started_at, s.ended_at,
             jsonb_array_length(s.questions) as question_count,
             (select count(*) from public.quiz_players p where p.session_id = s.id) as players
        from public.quiz_sessions s
       where s.class_id = c.id
       order by s.created_at desc
       limit 30) x), '[]'::json);
end $$;

-- 학생: 내 글 수정
create or replace function public.writing_update(p_code text, p_name text, p_writing_id uuid,
    p_kind text default null, p_content text default null, p_round text default null,
    p_page text default null, p_session_date date default null,
    p_book_id uuid default null, p_book_title text default null)
returns json language plpgsql security definer
set search_path = public as $$
declare c public.classes; w public.writings; bt text; nb uuid;
begin
  c := public._class_by_code(p_code);
  select * into w from public.writings
   where id = p_writing_id and class_id = c.id and student_name = trim(p_name);
  if w.id is null then raise exception '내가 쓴 글만 고칠 수 있어요.' using errcode='P0001'; end if;
  if p_content is not null and length(trim(p_content)) < 1 then
    raise exception '내용을 입력해 주세요.' using errcode='P0001';
  end if;
  nb := coalesce(p_book_id, w.book_id);
  select title into bt from public.books where id = nb;
  update public.writings set
    kind = coalesce(nullif(p_kind,''), kind),
    content = coalesce(nullif(trim(coalesce(p_content,'')),''), content),
    round = coalesce(p_round, round),
    page = coalesce(p_page, page),
    session_date = coalesce(p_session_date, session_date),
    book_id = nb,
    book_title = coalesce(bt, nullif(coalesce(p_book_title,''),''), book_title, '')
  where id = w.id
  returning * into w;
  return json_build_object('id', w.id);
end $$;

-- 학생: 내 문집 (내 글만)
create or replace function public.student_anthology(p_code text, p_name text,
    p_from date default null, p_to date default null)
returns json language plpgsql security definer
set search_path = public as $$
declare c public.classes; tname text; tt text;
begin
  c := public._class_by_code(p_code);
  tname := trim(p_name);
  select te.name into tt from public.teachers te where te.id = c.teacher_id;
  return json_build_object(
    'class', json_build_object('id', c.id, 'name', c.name, 'description', c.description, 'schedule', c.schedule),
    'teacher', coalesce(tt, ''),
    'from', p_from, 'to', p_to,
    'count', (select count(*) from public.writings w where w.class_id = c.id and w.student_name = tname
               and (p_from is null or coalesce(w.session_date, w.created_at::date) >= p_from)
               and (p_to is null or coalesce(w.session_date, w.created_at::date) <= p_to)),
    'students', json_build_array(json_build_object(
      'name', tname,
      'n', (select count(*) from public.writings w where w.class_id = c.id and w.student_name = tname))),
    'entries', coalesce((select json_agg(e order by e.book_title, e.d) from (
        select w.id, w.student_name, w.kind, w.round, w.page, w.content,
               coalesce(nullif(w.book_title,''), b.title, '') as book_title,
               b.author, b.publisher, b.cover_url, b.stage,
               coalesce(w.session_date, w.created_at::date) as d
          from public.writings w left join public.books b on b.id = w.book_id
         where w.class_id = c.id and w.student_name = tname
           and (p_from is null or coalesce(w.session_date, w.created_at::date) >= p_from)
           and (p_to is null or coalesce(w.session_date, w.created_at::date) <= p_to)) e), '[]'::json)
  );
end $$;

-- ---------- 퀴즈 템플릿 ----------
create or replace function public.quiz_list(p_name text, p_code text)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  return coalesce((
    select json_agg(json_build_object(
      'id', q.id, 'title', q.title, 'book_id', q.book_id, 'book_title', b.title,
      'cover_url', b.cover_url, 'question_count', jsonb_array_length(q.questions),
      'is_shared', q.is_shared, 'mine', (q.teacher_id = t.id), 'created_at', q.created_at,
      'questions', q.questions
    ) order by q.created_at desc)
    from public.quizzes q left join public.books b on b.id = q.book_id
    where q.is_shared or q.teacher_id = t.id), '[]'::json);
end $$;

create or replace function public.quiz_create(p_name text, p_code text, p_title text,
    p_book_id uuid, p_questions jsonb)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; q public.quizzes;
begin
  t := public.t_check(p_name, p_code);
  if length(trim(coalesce(p_title,''))) < 1 then
    raise exception '퀴즈 제목을 입력해 주세요.' using errcode='P0001';
  end if;
  if jsonb_array_length(coalesce(p_questions,'[]'::jsonb)) < 1 then
    raise exception '문제를 하나 이상 넣어 주세요.' using errcode='P0001';
  end if;
  insert into public.quizzes (teacher_id, book_id, title, questions)
  values (t.id, p_book_id, trim(p_title), p_questions)
  returning * into q;
  return json_build_object('id', q.id, 'title', q.title);
end $$;

create or replace function public.quiz_delete(p_name text, p_code text, p_quiz_id uuid)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  delete from public.quizzes where id = p_quiz_id and teacher_id = t.id;
  if not found then raise exception '내가 만든 퀴즈만 지울 수 있어요.' using errcode='P0001'; end if;
  return json_build_object('ok', true);
end $$;

-- ---------- 실시간 퀴즈 세션 ----------
create or replace function public.quiz_start(p_name text, p_code text, p_class_id uuid,
    p_quiz_id uuid default null, p_title text default null, p_questions jsonb default null)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; c public.classes; q public.quizzes; s public.quiz_sessions;
        qs jsonb; qtitle text;
begin
  t := public.t_check(p_name, p_code);
  select * into c from public.classes where id = p_class_id and teacher_id = t.id;
  if c.id is null then raise exception '반을 찾을 수 없습니다.' using errcode='P0001'; end if;
  if p_quiz_id is not null then
    select * into q from public.quizzes where id = p_quiz_id;
    qs := q.questions; qtitle := q.title;
  end if;
  if p_questions is not null and jsonb_array_length(p_questions) > 0 then qs := p_questions; end if;
  if p_title is not null and length(trim(p_title)) > 0 then qtitle := trim(p_title); end if;
  if qs is null or jsonb_array_length(qs) = 0 then
    raise exception '문제가 없습니다.' using errcode='P0001';
  end if;
  -- 이전 세션 정리
  update public.quiz_sessions set status='ended', ended_at=now()
   where class_id = c.id and status in ('waiting','running');
  insert into public.quiz_sessions (class_id, teacher_id, quiz_id, title, questions, status)
  values (c.id, t.id, p_quiz_id, coalesce(qtitle,'퀴즈'), qs, 'waiting')
  returning * into s;
  return json_build_object('id', s.id, 'title', s.title, 'class_name', c.name,
                           'join_code', c.join_code, 'question_count', jsonb_array_length(qs));
end $$;

create or replace function public.quiz_state(p_name text, p_code text, p_session_id uuid)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; s public.quiz_sessions; q jsonb;
begin
  t := public.t_check(p_name, p_code);
  select * into s from public.quiz_sessions where id = p_session_id and teacher_id = t.id;
  if s.id is null then raise exception '퀴즈를 찾을 수 없습니다.' using errcode='P0001'; end if;
  q := s.questions -> s.current_index;
  return json_build_object(
    'session', json_build_object('id', s.id, 'title', s.title, 'status', s.status,
        'current_index', s.current_index, 'reveal', s.reveal,
        'question_count', jsonb_array_length(s.questions),
        'class_id', s.class_id, 'class_name', (select name from public.classes where id = s.class_id),
        'join_code', (select join_code from public.classes where id = s.class_id)),
    'question', q,
    'players', coalesce((select json_agg(json_build_object(
        'id', p.id, 'name', p.name, 'score', p.score,
        'answered', (select count(*) from public.quiz_answers a where a.player_id = p.id),
        'answered_current', exists (select 1 from public.quiz_answers a
                                     where a.player_id = p.id and a.q_index = s.current_index),
        'last_seen', p.last_seen
      ) order by p.score desc, p.joined_at)
      from public.quiz_players p where p.session_id = s.id), '[]'::json),
    'distribution', coalesce((select json_agg(json_build_object('choice', c.choice, 'n', c.n) order by c.choice)
      from (select a.choice, count(*) as n from public.quiz_answers a
             where a.session_id = s.id and a.q_index = s.current_index group by a.choice) c), '[]'::json),
    'correct_count', (select count(*) from public.quiz_answers a
                       where a.session_id = s.id and a.q_index = s.current_index and a.is_correct),
    'total_answers', (select count(*) from public.quiz_answers a
                       where a.session_id = s.id and a.q_index = s.current_index)
  );
end $$;

create or replace function public.quiz_advance(p_name text, p_code text, p_session_id uuid, p_action text)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; s public.quiz_sessions; n int;
begin
  t := public.t_check(p_name, p_code);
  select * into s from public.quiz_sessions where id = p_session_id and teacher_id = t.id;
  if s.id is null then raise exception '퀴즈를 찾을 수 없습니다.' using errcode='P0001'; end if;
  n := jsonb_array_length(s.questions);
  if p_action = 'open' then
    update public.quiz_sessions set status='running', started_at=coalesce(started_at, now()), reveal=false
     where id = s.id;
  elsif p_action = 'reveal' then
    update public.quiz_sessions set reveal = true, status='running' where id = s.id;
  elsif p_action = 'next' then
    if s.current_index + 1 >= n then
      update public.quiz_sessions set status='ended', ended_at=now(), reveal=true where id = s.id;
    else
      update public.quiz_sessions set current_index = s.current_index + 1, reveal = false where id = s.id;
    end if;
  elsif p_action = 'prev' then
    update public.quiz_sessions set current_index = greatest(s.current_index - 1, 0), reveal = false where id = s.id;
  elsif p_action = 'end' then
    update public.quiz_sessions set status='ended', ended_at=now() where id = s.id;
  else
    raise exception '알 수 없는 동작입니다.' using errcode='P0001';
  end if;
  select * into s from public.quiz_sessions where id = s.id;
  return json_build_object('status', s.status, 'current_index', s.current_index, 'reveal', s.reveal);
end $$;

create or replace function public.quiz_lookup(p_code text)
returns json language plpgsql security definer
set search_path = public as $$
declare c public.classes; s public.quiz_sessions;
begin
  c := public._class_by_code(p_code);
  select * into s from public.quiz_sessions
   where class_id = c.id and status in ('waiting','running')
   order by created_at desc limit 1;
  if s.id is null then
    return json_build_object('class_name', c.name, 'active', null);
  end if;
  return json_build_object('class_name', c.name, 'active', json_build_object(
    'id', s.id, 'title', s.title, 'status', s.status,
    'question_count', jsonb_array_length(s.questions),
    'joined', (select count(*) from public.quiz_players p where p.session_id = s.id)
  ));
end $$;

create or replace function public.quiz_join(p_session_id uuid, p_code text, p_name text)
returns json language plpgsql security definer
set search_path = public as $$
declare c public.classes; s public.quiz_sessions; p public.quiz_players;
begin
  c := public._class_by_code(p_code);
  select * into s from public.quiz_sessions where id = p_session_id and class_id = c.id;
  if s.id is null then raise exception '진행 중인 퀴즈를 찾을 수 없습니다.' using errcode='P0001'; end if;
  if s.status = 'ended' then
    return json_build_object('ended', true, 'title', s.title);
  end if;
  insert into public.quiz_players (session_id, name) values (s.id, trim(p_name))
  on conflict (session_id, name) do update set last_seen = now()
  returning * into p;
  return json_build_object('player_id', p.id, 'name', p.name, 'session_id', s.id, 'title', s.title);
end $$;

create or replace function public.quiz_my_state(p_session_id uuid, p_code text, p_name text)
returns json language plpgsql security definer
set search_path = public as $$
declare c public.classes; s public.quiz_sessions; p public.quiz_players; q jsonb; n int;
begin
  c := public._class_by_code(p_code);
  select * into s from public.quiz_sessions where id = p_session_id and class_id = c.id;
  if s.id is null then raise exception '퀴즈를 찾을 수 없습니다.' using errcode='P0001'; end if;
  select * into p from public.quiz_players where session_id = s.id and name = trim(p_name);
  if p.id is null then
    return json_build_object('joined', false, 'status', s.status, 'title', s.title);
  end if;
  update public.quiz_players set last_seen = now() where id = p.id;
  q := s.questions -> s.current_index;
  n := jsonb_array_length(s.questions);
  -- 정답은 공개(reveal)되었거나 끝났을 때만 알려 줍니다.
  if not (s.reveal or s.status = 'ended') then
    q := q - 'answer';
  end if;
  return json_build_object(
    'joined', true, 'status', s.status, 'title', s.title,
    'current_index', s.current_index, 'question_count', n, 'reveal', s.reveal,
    'question', q,
    'my_answer', (select a.choice from public.quiz_answers a
                   where a.session_id = s.id and a.player_id = p.id and a.q_index = s.current_index),
    'my_score', p.score,
    'answer_count', (select count(*) from public.quiz_players x where x.session_id = s.id),
    'answered_count', (select count(*) from public.quiz_answers a
                        where a.session_id = s.id and a.q_index = s.current_index),
    'leaders', coalesce((select json_agg(json_build_object('name', x.name, 'score', x.score) order by x.score desc, x.joined_at)
                         from (select * from public.quiz_players y where y.session_id = s.id order by y.score desc, y.joined_at limit 5) x), '[]'::json)
  );
end $$;

create or replace function public.quiz_answer(p_session_id uuid, p_code text, p_name text,
    p_q_index int, p_choice int)
returns json language plpgsql security definer
set search_path = public as $$
declare c public.classes; s public.quiz_sessions; p public.quiz_players;
        correct int; ok boolean; existed uuid;
begin
  c := public._class_by_code(p_code);
  select * into s from public.quiz_sessions where id = p_session_id and class_id = c.id;
  if s.id is null then raise exception '퀴즈를 찾을 수 없습니다.' using errcode='P0001'; end if;
  if s.status <> 'running' then raise exception '지금은 답할 수 없어요.' using errcode='P0001'; end if;
  select * into p from public.quiz_players where session_id = s.id and name = trim(p_name);
  if p.id is null then raise exception '먼저 퀴즈에 참여해 주세요.' using errcode='P0001'; end if;
  correct := (s.questions -> p_q_index ->> 'answer')::int;
  ok := (p_choice = correct);
  select id into existed from public.quiz_answers
   where session_id = s.id and player_id = p.id and q_index = p_q_index;
  if existed is null then
    insert into public.quiz_answers (session_id, player_id, q_index, choice, is_correct)
    values (s.id, p.id, p_q_index, p_choice, ok);
    if ok then update public.quiz_players set score = score + 1 where id = p.id; end if;
  else
    update public.quiz_answers set choice = p_choice, is_correct = ok, answered_at = now()
     where id = existed;
    -- 점수 재계산
    update public.quiz_players set score = (select count(*) from public.quiz_answers a
                                             where a.player_id = p.id and a.is_correct)
     where id = p.id;
  end if;
  return json_build_object('ok', true, 'q_index', p_q_index);
end $$;

-- ---------- grants ----------
grant execute on function
  public.teacher_register(text,text), public.teacher_login(text,text), public.teacher_update(text,text,text,text),
  public.teacher_change_code(text,text,text),
  public.class_list(text,text), public.class_create(text,text,text,text,text),
  public.class_update(text,text,uuid,text,text,text), public.class_new_code(text,text,uuid),
  public.class_set_code(text,text,uuid,text),
  public.class_delete(text,text,uuid), public.class_roster(text,text,uuid),
  public.student_add(text,text,uuid,text), public.student_remove(text,text,uuid),
  public.catalog(text,text), public.book_detail(text,text,uuid),
  public.material_add(text,text,uuid,text,text,text,text), public.material_delete(text,text,uuid),
  public.class_writings(text,text,uuid,uuid,text,text,date,date,int),
  public.writing_delete(text,text,uuid),
  public.anthology(text,text,uuid,date,date,uuid,text),
  public.student_join(text,text), public.student_feed(text,text,int), public.student_books(text,text),
  public.my_writings(text,text), public.class_books_list(text,text,uuid), public.student_class_books(text),
  public.student_book(text,uuid), public.student_quiz_list(text),
  public.student_submit(text,text,uuid,text,text,text,text,date,text),
  public.writing_update(text,text,uuid,text,text,text,text,date,uuid,text),
  public.student_anthology(text,text,date,date),
  public.student_delete(text,text,uuid),
  public.quiz_list(text,text), public.quiz_create(text,text,text,uuid,jsonb), public.quiz_delete(text,text,uuid),
  public.quiz_start(text,text,uuid,uuid,text,jsonb), public.quiz_state(text,text,uuid),
  public.quiz_advance(text,text,uuid,text), public.quiz_lookup(text),
  public.quiz_join(uuid,text,text), public.quiz_my_state(uuid,text,text), public.quiz_answer(uuid,text,text,int,int)
to anon, authenticated;

-- ---------- storage: 수업 자료 파일 ----------
insert into storage.buckets (id, name, public)
values ('materials', 'materials', true)
on conflict (id) do nothing;

drop policy if exists "materials read" on storage.objects;
create policy "materials read" on storage.objects
  for select using (bucket_id = 'materials');

drop policy if exists "materials upload" on storage.objects;
create policy "materials upload" on storage.objects
  for insert with check (bucket_id = 'materials');

-- ---------- realtime: 진행 상황 broadcast 용 ----------
alter publication supabase_realtime add table public.quiz_answers;
alter publication supabase_realtime add table public.quiz_players;

-- ============================================================
--  2026-12-08 개정 (아래부터가 현재 운영 DB에 적용된 최신 정의입니다)
--  · writings: 글쓰기 주제(topic)·선생님 코멘트·수정본(version/versions)
--  · class_books: 미래 책 보관(archived) — 이번 달까지 읽은 책만 보이기
--  · 교사: 책별·학생별 모아보기 + 글쓰기 코멘트/수정본 이력
--  · 서명이 바뀐 함수는 drop 후 재정의하므로 위쪽 옛 정의는 이 구역에서 대체됩니다.
-- ============================================================

-- ============================================================
--  ezinbook · 2026-12-08 update
--  1) 글쓰기 주제(topic) + 교사 코멘트 + 수정본 버전 이력
--  2) 반별 읽은 책: 이번 달(2026-12)까지 보이도록 미래 책 보관(archived)
-- ============================================================


-- ---------- 1. writings 새 칸 ----------
alter table public.writings
  add column if not exists topic           text not null default '',
  add column if not exists teacher_comment text not null default '',
  add column if not exists commented_at    timestamptz,
  add column if not exists version         int  not null default 1,
  add column if not exists versions        jsonb not null default '[]'::jsonb,
  add column if not exists updated_at      timestamptz not null default now(),
  add column if not exists comment_history jsonb not null default '[]'::jsonb;

-- ---------- 2. class_books: 미래 책 보관 ----------
alter table public.class_books
  add column if not exists archived boolean not null default false;

-- ---------- 3. 서명이 바뀌는 함수는 먼저 제거 ----------
drop function if exists public.student_submit(text,text,uuid,text,text,text,text,date,text);
drop function if exists public.writing_update(text,text,uuid,text,text,text,text,date,uuid,text);

-- ---------- 4. 학생 제출 (글쓰기 주제 포함) ----------
create or replace function public.student_submit(p_code text, p_name text, p_book_id uuid,
    p_kind text, p_content text, p_round text default '', p_page text default '',
    p_session_date date default null, p_book_title text default '', p_topic text default '')
returns json language plpgsql security definer
set search_path = public as $$
declare c public.classes; w public.writings; bt text;
begin
  c := public._class_by_code(p_code);
  if length(trim(coalesce(p_content,''))) < 1 then
    raise exception '내용을 입력해 주세요.' using errcode='P0001';
  end if;
  select title into bt from public.books where id = p_book_id;
  insert into public.writings (class_id, book_id, book_title, student_name, kind, round, page, content,
                               session_date, topic, source)
  values (c.id, p_book_id, coalesce(bt, nullif(p_book_title,''), ''),
          trim(p_name), coalesce(nullif(p_kind,''),'질문'), coalesce(p_round,''), coalesce(p_page,''),
          trim(p_content), coalesce(p_session_date, current_date), trim(coalesce(p_topic,'')), 'app')
  returning * into w;
  return json_build_object('id', w.id, 'created_at', w.created_at, 'version', w.version);
end $$;

-- ---------- 5. 학생 수정 (글쓰기는 수정본 번호가 올라감) ----------
create or replace function public.writing_update(p_code text, p_name text, p_writing_id uuid,
    p_kind text default null, p_content text default null, p_round text default null,
    p_page text default null, p_session_date date default null,
    p_book_id uuid default null, p_book_title text default null, p_topic text default null)
returns json language plpgsql security definer
set search_path = public as $$
declare c public.classes; w public.writings; bt text; nb uuid;
        nk text; nc text; nt text; np text; nver int; nvs jsonb;
begin
  c := public._class_by_code(p_code);
  select * into w from public.writings
   where id = p_writing_id and class_id = c.id and student_name = trim(p_name);
  if w.id is null then raise exception '내가 쓴 글만 고칠 수 있어요.' using errcode='P0001'; end if;
  if p_content is not null and length(trim(p_content)) < 1 then
    raise exception '내용을 입력해 주세요.' using errcode='P0001';
  end if;
  nb := coalesce(p_book_id, w.book_id);
  select title into bt from public.books where id = nb;

  nk  := coalesce(nullif(p_kind,''), w.kind);
  nc  := coalesce(nullif(trim(coalesce(p_content,'')),''), w.content);
  nt  := case when p_topic is null then coalesce(w.topic,'') else trim(p_topic) end;
  np  := case when p_page is null then coalesce(w.page,'') else coalesce(p_page,'') end;
  nver := w.version;
  nvs  := coalesce(w.versions, '[]'::jsonb);

  -- 글쓰기: 내용이나 주제가 실제로 바뀌면 이전 원고를 남기고 수정본 번호를 올립니다.
  if nk = '글쓰기' then
    if w.kind <> '글쓰기' then
      nver := 1; nvs := '[]'::jsonb;
    elsif nc is distinct from w.content or nt is distinct from coalesce(w.topic,'') then
      nvs := nvs || jsonb_build_object(
        'version', w.version, 'topic', coalesce(w.topic,''), 'content', w.content,
        'page', coalesce(w.page,''), 'session_date', w.session_date, 'saved_at', w.updated_at);
      nver := w.version + 1;
    end if;
  end if;

  update public.writings set
    kind = nk,
    content = nc,
    round = coalesce(p_round, round),
    page = np,
    session_date = coalesce(p_session_date, session_date),
    topic = nt,
    book_id = nb,
    book_title = coalesce(bt, nullif(coalesce(p_book_title,''),''), book_title, ''),
    version = nver,
    versions = nvs,
    updated_at = now()
  where id = w.id
  returning * into w;
  return json_build_object('id', w.id, 'version', w.version);
end $$;

-- ---------- 6. 교사 코멘트 (글쓰기 전용) ----------
create or replace function public.writing_comment(p_name text, p_code text, p_writing_id uuid, p_comment text)
returns json language plpgsql security definer
set search_path = public as $$
declare t public.teachers; w public.writings;
begin
  t := public.t_check(p_name, p_code);
  select x.* into w
    from public.writings x join public.classes c on c.id = x.class_id
   where x.id = p_writing_id and c.teacher_id = t.id;
  if w.id is null then raise exception '글을 찾을 수 없습니다.' using errcode='P0001'; end if;
  if w.kind <> '글쓰기' then
    raise exception '선생님 코멘트는 글쓰기에만 남길 수 있어요.' using errcode='P0001';
  end if;
  update public.writings
     set teacher_comment = trim(coalesce(p_comment,'')),
         commented_at = case when trim(coalesce(p_comment,'')) = '' then null else now() end
   where id = w.id
  returning * into w;
  return json_build_object('id', w.id, 'teacher_comment', w.teacher_comment, 'commented_at', w.commented_at);
end $$;

-- 글쓰기 수정본 이력
create or replace function public.writing_versions(p_name text, p_code text, p_writing_id uuid)
returns json language plpgsql security definer
set search_path = public as $$
declare t public.teachers; w public.writings;
begin
  t := public.t_check(p_name, p_code);
  select x.* into w from public.writings x join public.classes c on c.id = x.class_id
   where x.id = p_writing_id and c.teacher_id = t.id;
  if w.id is null then raise exception '글을 찾을 수 없습니다.' using errcode='P0001'; end if;
  return json_build_object(
    'version', w.version, 'topic', coalesce(w.topic,''), 'content', w.content,
    'page', coalesce(w.page,''), 'updated_at', w.updated_at,
    'versions', coalesce(w.versions, '[]'::jsonb)
  );
end $$;

-- ---------- 7. 교사: 책 하나로 모아 보기 (모든 반) ----------
create or replace function public.teacher_book_writings(p_name text, p_code text, p_book_id uuid)
returns json language plpgsql security definer
set search_path = public as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  return coalesce((
    select json_agg(json_build_object(
      'id', w.id, 'class_id', w.class_id, 'class_name', c.name,
      'student_name', w.student_name, 'kind', w.kind, 'topic', coalesce(w.topic,''),
      'page', w.page, 'content', w.content, 'session_date', w.session_date,
      'created_at', w.created_at, 'version', w.version,
      'teacher_comment', coalesce(w.teacher_comment,''), 'commented_at', w.commented_at,
      'book_id', w.book_id, 'book_title', coalesce(nullif(w.book_title,''), b.title, '')
    ) order by c.name, coalesce(w.session_date, w.created_at::date), w.created_at)
    from public.writings w
    join public.classes c on c.id = w.class_id
    left join public.books b on b.id = w.book_id
   where c.teacher_id = t.id and w.book_id = p_book_id), '[]'::json);
end $$;

-- ---------- 8. 교사: 학생 이름 하나로 모아 보기 (모든 반) ----------
create or replace function public.teacher_student_writings(p_name text, p_code text, p_student text)
returns json language plpgsql security definer
set search_path = public as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  return coalesce((
    select json_agg(json_build_object(
      'id', w.id, 'class_id', w.class_id, 'class_name', c.name,
      'student_name', w.student_name, 'kind', w.kind, 'topic', coalesce(w.topic,''),
      'page', w.page, 'content', w.content, 'session_date', w.session_date,
      'created_at', w.created_at, 'version', w.version,
      'teacher_comment', coalesce(w.teacher_comment,''), 'commented_at', w.commented_at,
      'book_id', w.book_id, 'book_title', coalesce(nullif(w.book_title,''), b.title, ''),
      'cover_url', b.cover_url
    ) order by coalesce(w.session_date, w.created_at::date), w.created_at)
    from public.writings w
    join public.classes c on c.id = w.class_id
    left join public.books b on b.id = w.book_id
   where c.teacher_id = t.id and w.student_name = trim(p_student)), '[]'::json);
end $$;

-- ---------- 9. 목록 RPC: 새 칸 내려주기 ----------
create or replace function public.class_writings(p_name text, p_code text, p_class_id uuid,
    p_book_id uuid default null, p_student text default null, p_kind text default null,
    p_from date default null, p_to date default null, p_limit int default 500)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  if not exists (select 1 from public.classes where id = p_class_id and teacher_id = t.id) then
    raise exception '반을 찾을 수 없습니다.' using errcode='P0001';
  end if;
  return coalesce((
    select json_agg(json_build_object(
      'id', w.id, 'student_name', w.student_name, 'kind', w.kind, 'round', w.round,
      'page', w.page, 'content', w.content, 'session_date', w.session_date,
      'created_at', w.created_at, 'source', w.source, 'topic', coalesce(w.topic,''),
      'version', w.version, 'updated_at', w.updated_at,
      'teacher_comment', coalesce(w.teacher_comment,''), 'commented_at', w.commented_at,
      'book_id', w.book_id, 'book_title', coalesce(nullif(w.book_title,''), b.title, ''),
      'cover_url', b.cover_url
    ) order by coalesce(w.session_date, w.created_at::date) desc, w.created_at desc)
    from public.writings w left join public.books b on b.id = w.book_id
    where w.class_id = p_class_id
      and (p_book_id is null or w.book_id = p_book_id)
      and (p_student is null or w.student_name = p_student)
      and (p_kind is null or w.kind = p_kind)
      and (p_from is null or coalesce(w.session_date, w.created_at::date) >= p_from)
      and (p_to is null or coalesce(w.session_date, w.created_at::date) <= p_to)
    limit least(coalesce(p_limit,500), 2000)), '[]'::json);
end $$;

create or replace function public.my_writings(p_code text, p_name text)
returns json language plpgsql security definer
set search_path = public as $$
declare c public.classes;
begin
  c := public._class_by_code(p_code);
  return coalesce((
    select json_agg(json_build_object(
      'id', w.id, 'student_name', w.student_name, 'kind', w.kind, 'round', w.round,
      'page', w.page, 'content', w.content, 'session_date', w.session_date, 'created_at', w.created_at,
      'book_title', coalesce(nullif(w.book_title,''), b.title, ''), 'cover_url', b.cover_url,
      'book_id', w.book_id, 'mine', true, 'topic', coalesce(w.topic,''),
      'version', w.version, 'updated_at', w.updated_at,
      'teacher_comment', coalesce(w.teacher_comment,''), 'commented_at', w.commented_at
    ) order by coalesce(w.session_date, w.created_at::date) asc, w.created_at asc)
    from public.writings w left join public.books b on b.id = w.book_id
    where w.class_id = c.id and w.student_name = trim(p_name)
    limit 1000), '[]'::json);
end $$;

create or replace function public.student_feed(p_code text, p_name text, p_limit int default 100)
returns json language plpgsql security definer
set search_path = public as $$
declare c public.classes;
begin
  c := public._class_by_code(p_code);
  -- 프라이버시: 학생에게는 자기 글만 내려줍니다.
  return coalesce((
    select json_agg(json_build_object(
      'id', w.id, 'student_name', w.student_name, 'kind', w.kind, 'round', w.round,
      'page', w.page, 'content', w.content, 'session_date', w.session_date, 'created_at', w.created_at,
      'book_title', coalesce(nullif(w.book_title,''), b.title, ''), 'cover_url', b.cover_url,
      'book_id', w.book_id, 'mine', true, 'topic', coalesce(w.topic,''),
      'version', w.version, 'teacher_comment', coalesce(w.teacher_comment,''), 'commented_at', w.commented_at
    ) order by coalesce(w.session_date, w.created_at::date) desc, w.created_at desc)
    from public.writings w left join public.books b on b.id = w.book_id
    where w.class_id = c.id and w.student_name = trim(p_name)
    limit least(coalesce(p_limit,100), 300)), '[]'::json);
end $$;

create or replace function public.anthology(p_name text, p_code text, p_class_id uuid,
    p_from date default null, p_to date default null, p_book_id uuid default null, p_student text default null)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; c public.classes;
begin
  t := public.t_check(p_name, p_code);
  select * into c from public.classes where id = p_class_id and teacher_id = t.id;
  if c.id is null then raise exception '반을 찾을 수 없습니다.' using errcode='P0001'; end if;
  return json_build_object(
    'class', json_build_object('id', c.id, 'name', c.name, 'description', c.description, 'schedule', c.schedule),
    'teacher', t.name,
    'from', p_from, 'to', p_to,
    'count', (select count(*) from public.writings w where w.class_id = c.id
               and (p_book_id is null or w.book_id = p_book_id)
               and (p_student is null or w.student_name = p_student)
               and (p_from is null or coalesce(w.session_date, w.created_at::date) >= p_from)
               and (p_to is null or coalesce(w.session_date, w.created_at::date) <= p_to)),
    'students', coalesce((select json_agg(x order by x.name) from (
        select w.student_name as name, count(*) as n,
               min(coalesce(w.session_date, w.created_at::date)) as first_date,
               max(coalesce(w.session_date, w.created_at::date)) as last_date
          from public.writings w where w.class_id = c.id
           and (p_book_id is null or w.book_id = p_book_id)
           and (p_student is null or w.student_name = p_student)
           and (p_from is null or coalesce(w.session_date, w.created_at::date) >= p_from)
           and (p_to is null or coalesce(w.session_date, w.created_at::date) <= p_to)
         group by w.student_name) x), '[]'::json),
    'entries', coalesce((select json_agg(e order by e.book_title, e.student_name, e.d) from (
        select w.id, w.student_name, w.kind, w.round, w.page, w.content,
               coalesce(w.topic,'') as topic, w.teacher_comment,
               coalesce(nullif(w.book_title,''), b.title, '') as book_title,
               b.author, b.publisher, b.cover_url, b.stage,
               coalesce(w.session_date, w.created_at::date) as d
          from public.writings w left join public.books b on b.id = w.book_id
         where w.class_id = c.id
           and (p_book_id is null or w.book_id = p_book_id)
           and (p_student is null or w.student_name = p_student)
           and (p_from is null or coalesce(w.session_date, w.created_at::date) >= p_from)
           and (p_to is null or coalesce(w.session_date, w.created_at::date) <= p_to)) e), '[]'::json)
  );
end $$;

create or replace function public.student_anthology(p_code text, p_name text,
    p_from date default null, p_to date default null)
returns json language plpgsql security definer
set search_path = public as $$
declare c public.classes; tname text; tt text;
begin
  c := public._class_by_code(p_code);
  tname := trim(p_name);
  select te.name into tt from public.teachers te where te.id = c.teacher_id;
  return json_build_object(
    'class', json_build_object('id', c.id, 'name', c.name, 'description', c.description, 'schedule', c.schedule),
    'teacher', coalesce(tt, ''),
    'from', p_from, 'to', p_to,
    'count', (select count(*) from public.writings w where w.class_id = c.id and w.student_name = tname
               and (p_from is null or coalesce(w.session_date, w.created_at::date) >= p_from)
               and (p_to is null or coalesce(w.session_date, w.created_at::date) <= p_to)),
    'students', json_build_array(json_build_object(
      'name', tname,
      'n', (select count(*) from public.writings w where w.class_id = c.id and w.student_name = tname))),
    'entries', coalesce((select json_agg(e order by e.book_title, e.d) from (
        select w.id, w.student_name, w.kind, w.round, w.page, w.content,
               coalesce(w.topic,'') as topic, w.teacher_comment,
               coalesce(nullif(w.book_title,''), b.title, '') as book_title,
               b.author, b.publisher, b.cover_url, b.stage,
               coalesce(w.session_date, w.created_at::date) as d
          from public.writings w left join public.books b on b.id = w.book_id
         where w.class_id = c.id and w.student_name = tname
           and (p_from is null or coalesce(w.session_date, w.created_at::date) >= p_from)
           and (p_to is null or coalesce(w.session_date, w.created_at::date) <= p_to)) e), '[]'::json)
  );
end $$;

-- ---------- 10. 읽은 책: 보관된(미래) 책은 빼고 ----------
create or replace function public.class_books_list(p_name text, p_code text, p_class_id uuid)
returns json language plpgsql security definer
set search_path = public as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  if not exists (select 1 from public.classes where id = p_class_id and teacher_id = t.id) then
    raise exception '반을 찾을 수 없습니다.' using errcode='P0001';
  end if;
  if not exists (select 1 from public.class_books where class_id = p_class_id) then
    return coalesce((
      select json_agg(json_build_object(
        'id', b.id, 'seq', x.seq, 'read_on', x.first_date, 'note', '',
        'book_id', b.id, 'title', b.title, 'author', b.author, 'publisher', b.publisher,
        'pages', b.pages, 'genre', b.genre, 'cover_url', b.cover_url, 'stage', b.stage
      ) order by x.first_date nulls last, b.title)
      from (
        select w.book_id, min(coalesce(w.session_date, w.created_at::date)) as first_date,
               row_number() over (order by min(coalesce(w.session_date, w.created_at::date))) as seq
          from public.writings w
         where w.class_id = p_class_id and w.book_id is not null
         group by w.book_id) x
      join public.books b on b.id = x.book_id), '[]'::json);
  end if;
  return coalesce((
    select json_agg(json_build_object(
      'id', cb.id, 'seq', cb.seq, 'read_on', cb.read_on, 'note', cb.note,
      'book_id', coalesce(cb.book_id, b.id), 'title', coalesce(nullif(b.title,''), cb.title),
      'author', b.author, 'publisher', b.publisher, 'pages', b.pages, 'genre', b.genre,
      'cover_url', b.cover_url, 'stage', b.stage
    ) order by cb.seq nulls last, cb.read_on nulls last, cb.title)
    from public.class_books cb left join public.books b on b.id = cb.book_id
    where cb.class_id = p_class_id and not cb.archived), '[]'::json);
end $$;

create or replace function public.student_class_books(p_code text)
returns json language plpgsql security definer
set search_path = public as $$
declare c public.classes;
begin
  c := public._class_by_code(p_code);
  if exists (select 1 from public.class_books where class_id = c.id) then
    return coalesce((
      select json_agg(json_build_object(
        'id', cb.id, 'seq', cb.seq, 'read_on', cb.read_on, 'note', cb.note,
        'book_id', coalesce(cb.book_id, b.id), 'title', coalesce(nullif(b.title,''), cb.title),
        'author', b.author, 'publisher', b.publisher, 'pages', b.pages, 'genre', b.genre,
        'cover_url', b.cover_url, 'stage', b.stage
      ) order by cb.seq nulls last, cb.read_on nulls last, cb.title)
      from public.class_books cb left join public.books b on b.id = cb.book_id
      where cb.class_id = c.id and not cb.archived), '[]'::json);
  end if;
  -- 반별 목록이 없으면 글쓰기 기록에서 읽은 책을 뽑아 씁니다.
  return coalesce((
    select json_agg(json_build_object(
      'id', b.id, 'seq', x.seq, 'read_on', x.first_date, 'note', '',
      'book_id', b.id, 'title', b.title, 'author', b.author, 'publisher', b.publisher,
      'pages', b.pages, 'genre', b.genre, 'cover_url', b.cover_url, 'stage', b.stage
    ) order by x.first_date nulls last, b.title)
    from (
      select w.book_id, min(coalesce(w.session_date, w.created_at::date)) as first_date,
             row_number() over (order by min(coalesce(w.session_date, w.created_at::date))) as seq
        from public.writings w
       where w.class_id = c.id and w.book_id is not null
       group by w.book_id) x
    join public.books b on b.id = x.book_id), '[]'::json);
end $$;

-- ---------- 11. 2026년 12월 뒤 책은 보관 처리 (지우지 않고 숨깁니다) ----------
update public.class_books cb
   set archived = true
 where cb.archived = false
   and (cb.read_on is null or cb.read_on > date '2026-12-31');

-- ---------- 12. 권한 ----------
grant execute on function
  public.student_submit(text,text,uuid,text,text,text,text,date,text,text),
  public.writing_update(text,text,uuid,text,text,text,text,date,uuid,text,text),
  public.writing_comment(text,text,uuid,text),
  public.writing_versions(text,text,uuid),
  public.teacher_book_writings(text,text,uuid),
  public.teacher_student_writings(text,text,text)
to anon, authenticated;



-- ================= 2026-12-08 2차: 교사 직접 수정 기능 =================
-- ---------- 13. 교사 직접 수정 기능 (2026-12-08) ----------
alter table public.class_books add column if not exists writing_topic text not null default '';

-- 읽은 책 목록에 글쓰기 주제 포함
create or replace function public.class_books_list(p_name text, p_code text, p_class_id uuid)
returns json language plpgsql security definer
set search_path = public as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  if not exists (select 1 from public.classes where id = p_class_id and teacher_id = t.id) then
    raise exception '반을 찾을 수 없습니다.' using errcode='P0001';
  end if;
  if not exists (select 1 from public.class_books where class_id = p_class_id) then
    return coalesce((
      select json_agg(json_build_object(
        'id', b.id, 'seq', x.seq, 'read_on', x.first_date, 'note', '', 'writing_topic', '',
        'book_id', b.id, 'title', b.title, 'author', b.author, 'publisher', b.publisher,
        'pages', b.pages, 'genre', b.genre, 'cover_url', b.cover_url, 'stage', b.stage
      ) order by x.first_date nulls last, b.title)
      from (
        select w.book_id, min(coalesce(w.session_date, w.created_at::date)) as first_date,
               row_number() over (order by min(coalesce(w.session_date, w.created_at::date))) as seq
          from public.writings w
         where w.class_id = p_class_id and w.book_id is not null
         group by w.book_id) x
      join public.books b on b.id = x.book_id), '[]'::json);
  end if;
  return coalesce((
    select json_agg(json_build_object(
      'id', cb.id, 'seq', cb.seq, 'read_on', cb.read_on, 'note', cb.note,
      'writing_topic', coalesce(cb.writing_topic, ''),
      'book_id', coalesce(cb.book_id, b.id), 'title', coalesce(nullif(b.title,''), cb.title),
      'author', b.author, 'publisher', b.publisher, 'pages', b.pages, 'genre', b.genre,
      'cover_url', b.cover_url, 'stage', b.stage
    ) order by cb.seq nulls last, cb.read_on nulls last, cb.title)
    from public.class_books cb left join public.books b on b.id = cb.book_id
    where cb.class_id = p_class_id and not cb.archived), '[]'::json);
end $$;

create or replace function public.student_class_books(p_code text)
returns json language plpgsql security definer
set search_path = public as $$
declare c public.classes;
begin
  c := public._class_by_code(p_code);
  if exists (select 1 from public.class_books where class_id = c.id) then
    return coalesce((
      select json_agg(json_build_object(
        'id', cb.id, 'seq', cb.seq, 'read_on', cb.read_on, 'note', cb.note,
        'writing_topic', coalesce(cb.writing_topic, ''),
        'book_id', coalesce(cb.book_id, b.id), 'title', coalesce(nullif(b.title,''), cb.title),
        'author', b.author, 'publisher', b.publisher, 'pages', b.pages, 'genre', b.genre,
        'cover_url', b.cover_url, 'stage', b.stage
      ) order by cb.seq nulls last, cb.read_on nulls last, cb.title)
      from public.class_books cb left join public.books b on b.id = cb.book_id
      where cb.class_id = c.id and not cb.archived), '[]'::json);
  end if;
  return coalesce((
    select json_agg(json_build_object(
      'id', b.id, 'seq', x.seq, 'read_on', x.first_date, 'note', '', 'writing_topic', '',
      'book_id', b.id, 'title', b.title, 'author', b.author, 'publisher', b.publisher,
      'pages', b.pages, 'genre', b.genre, 'cover_url', b.cover_url, 'stage', b.stage
    ) order by x.first_date nulls last, b.title)
    from (
      select w.book_id, min(coalesce(w.session_date, w.created_at::date)) as first_date,
             row_number() over (order by min(coalesce(w.session_date, w.created_at::date))) as seq
        from public.writings w
       where w.class_id = c.id and w.book_id is not null
       group by w.book_id) x
    join public.books b on b.id = x.book_id), '[]'::json);
end $$;

-- 질문·글 한 건 수정 (종류/책/학생/날짜/회차/쪽수/주제/본문)
create or replace function public.teacher_writing_update(
  p_name text, p_code text, p_writing_id uuid, p_kind text, p_book_id uuid,
  p_student text, p_date date, p_round text, p_page text, p_topic text, p_content text)
returns json language plpgsql security definer
set search_path = public as $$
declare t public.teachers; w public.writings; bt text;
begin
  t := public.t_check(p_name, p_code);
  select x.* into w from public.writings x join public.classes c on c.id = x.class_id
   where x.id = p_writing_id and c.teacher_id = t.id;
  if w.id is null then raise exception '글을 찾을 수 없습니다.' using errcode='P0001'; end if;
  if p_kind not in ('질문', '글쓰기') then
    raise exception '종류는 질문 또는 글쓰기만 고를 수 있어요.' using errcode='P0001';
  end if;
  if coalesce(trim(p_content), '') = '' then
    raise exception '내용을 넣어 주세요.' using errcode='P0001';
  end if;
  if coalesce(trim(p_student), '') = '' then
    raise exception '학생 이름을 넣어 주세요.' using errcode='P0001';
  end if;
  bt := '';
  if p_book_id is not null then select b.title into bt from public.books b where b.id = p_book_id; end if;
  update public.writings set
    kind = p_kind,
    book_id = p_book_id,
    book_title = coalesce(bt, ''),
    student_name = trim(p_student),
    session_date = p_date,
    round = coalesce(p_round, ''),
    page = coalesce(p_page, ''),
    topic = case when p_kind = '글쓰기' then coalesce(p_topic, '') else '' end,
    content = p_content
  where id = p_writing_id
  returning * into w;
  insert into public.students (class_id, name) values (w.class_id, w.student_name)
    on conflict (class_id, name) do nothing;
  return json_build_object(
    'id', w.id, 'kind', w.kind, 'student_name', w.student_name,
    'book_id', w.book_id, 'book_title', coalesce(nullif(w.book_title, ''), bt, ''),
    'session_date', w.session_date, 'round', coalesce(w.round, ''), 'page', coalesce(w.page, ''),
    'topic', coalesce(w.topic, ''), 'content', w.content, 'version', w.version,
    'teacher_comment', coalesce(w.teacher_comment, ''), 'commented_at', w.commented_at,
    'updated_at', w.updated_at);
end $$;

-- 읽은 책 추가
create or replace function public.teacher_book_add(p_name text, p_code text, p_class_id uuid,
  p_title text, p_book_id uuid default null, p_read_on date default null, p_writing_topic text default '')
returns json language plpgsql security definer
set search_path = public as $$
declare t public.teachers; nseq int; cb public.class_books;
begin
  t := public.t_check(p_name, p_code);
  if not exists (select 1 from public.classes where id = p_class_id and teacher_id = t.id) then
    raise exception '반을 찾을 수 없습니다.' using errcode='P0001';
  end if;
  if coalesce(trim(p_title), '') = '' then
    raise exception '책 제목을 넣어 주세요.' using errcode='P0001';
  end if;
  select coalesce(max(seq), 0) + 1 into nseq from public.class_books where class_id = p_class_id;
  insert into public.class_books (class_id, book_id, title, seq, read_on, note, writing_topic)
  values (p_class_id, p_book_id, trim(p_title), nseq, p_read_on, '', coalesce(p_writing_topic, ''))
  returning * into cb;
  return json_build_object('id', cb.id, 'seq', cb.seq);
end $$;

-- 읽은 책 수정 (제목/읽은 날짜/글쓰기 주제/보관)
create or replace function public.teacher_book_update(p_name text, p_code text, p_class_book_id uuid,
  p_title text, p_read_on date, p_writing_topic text, p_archived boolean)
returns json language plpgsql security definer
set search_path = public as $$
declare t public.teachers; cur public.class_books;
begin
  t := public.t_check(p_name, p_code);
  select cb.* into cur from public.class_books cb join public.classes c on c.id = cb.class_id
   where cb.id = p_class_book_id and c.teacher_id = t.id;
  if cur.id is null then raise exception '책을 찾을 수 없습니다.' using errcode='P0001'; end if;
  if coalesce(trim(p_title), '') = '' then
    raise exception '책 제목을 넣어 주세요.' using errcode='P0001';
  end if;
  update public.class_books set
    title = trim(p_title),
    read_on = p_read_on,
    writing_topic = coalesce(p_writing_topic, ''),
    archived = coalesce(p_archived, false)
  where id = p_class_book_id;
  return json_build_object('id', p_class_book_id, 'archived', coalesce(p_archived, false));
end $$;

-- 읽은 책 순서 옮기기 (p_dir -1 위로 / +1 아래로)
create or replace function public.teacher_book_move(p_name text, p_code text, p_class_book_id uuid, p_dir int)
returns json language plpgsql security definer
set search_path = public as $$
declare t public.teachers; cur public.class_books; other public.class_books;
begin
  t := public.t_check(p_name, p_code);
  select cb.* into cur from public.class_books cb join public.classes c on c.id = cb.class_id
   where cb.id = p_class_book_id and c.teacher_id = t.id;
  if cur.id is null then raise exception '책을 찾을 수 없습니다.' using errcode='P0001'; end if;
  if cur.seq is null then
    update public.class_books set seq = (select coalesce(max(seq), 0) + 1 from public.class_books where class_id = cur.class_id)
     where id = cur.id;
    select cb.* into cur from public.class_books cb where cb.id = cur.id;
  end if;
  if p_dir < 0 then
    select cb.* into other from public.class_books cb
     where cb.class_id = cur.class_id and not cb.archived and cb.seq < cur.seq
     order by cb.seq desc limit 1;
  else
    select cb.* into other from public.class_books cb
     where cb.class_id = cur.class_id and not cb.archived and cb.seq > cur.seq
     order by cb.seq asc limit 1;
  end if;
  if other.id is null then return json_build_object('moved', false); end if;
  update public.class_books set seq = other.seq where id = cur.id;
  update public.class_books set seq = cur.seq where id = other.id;
  return json_build_object('moved', true);
end $$;

-- 읽은 책 빼기 (보관하지 않고 완전히 삭제)
create or replace function public.teacher_book_delete(p_name text, p_code text, p_class_book_id uuid)
returns json language plpgsql security definer
set search_path = public as $$
declare t public.teachers; cur public.class_books;
begin
  t := public.t_check(p_name, p_code);
  select cb.* into cur from public.class_books cb join public.classes c on c.id = cb.class_id
   where cb.id = p_class_book_id and c.teacher_id = t.id;
  if cur.id is null then raise exception '책을 찾을 수 없습니다.' using errcode='P0001'; end if;
  delete from public.class_books where id = p_class_book_id;
  return json_build_object('deleted', true);
end $$;

-- 도서 목록 정보 수정
create or replace function public.book_update(p_name text, p_code text, p_book_id uuid,
  p_title text, p_author text, p_publisher text, p_pages int, p_stage text,
  p_cover_url text, p_note text, p_link text default '')
returns json language plpgsql security definer
set search_path = public as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  if not exists (select 1 from public.books where id = p_book_id) then
    raise exception '책을 찾을 수 없습니다.' using errcode='P0001';
  end if;
  if coalesce(trim(p_title), '') = '' then
    raise exception '책 제목을 넣어 주세요.' using errcode='P0001';
  end if;
  update public.books set
    title = trim(p_title),
    author = coalesce(p_author, ''),
    publisher = coalesce(p_publisher, ''),
    pages = p_pages,
    stage = coalesce(nullif(trim(p_stage), ''), stage),
    cover_url = coalesce(p_cover_url, ''),
    note = coalesce(p_note, ''),
    link = coalesce(p_link, '')
  where id = p_book_id;
  return json_build_object('id', p_book_id);
end $$;

-- 학생 이름 수정 (그 학생이 남긴 글의 이름도 함께 바꿈)
create or replace function public.student_rename(p_name text, p_code text, p_student_id uuid, p_new_name text)
returns json language plpgsql security definer
set search_path = public as $$
declare t public.teachers; st public.students; old_name text;
begin
  t := public.t_check(p_name, p_code);
  select s.* into st from public.students s join public.classes c on c.id = s.class_id
   where s.id = p_student_id and c.teacher_id = t.id;
  if st.id is null then raise exception '학생을 찾을 수 없습니다.' using errcode='P0001'; end if;
  if coalesce(trim(p_new_name), '') = '' then
    raise exception '새 이름을 넣어 주세요.' using errcode='P0001';
  end if;
  if exists (select 1 from public.students where class_id = st.class_id and name = trim(p_new_name) and id <> st.id) then
    raise exception '같은 이름의 학생이 이미 있어요.' using errcode='P0001';
  end if;
  old_name := st.name;
  update public.students set name = trim(p_new_name) where id = st.id;
  update public.writings set student_name = trim(p_new_name) where class_id = st.class_id and student_name = old_name;
  return json_build_object('id', st.id, 'name', trim(p_new_name), 'renamed_writings',
    (select count(*) from public.writings where class_id = st.class_id and student_name = trim(p_new_name)));
end $$;

grant execute on function
  public.teacher_writing_update(text,text,uuid,text,uuid,text,date,text,text,text,text),
  public.teacher_book_add(text,text,uuid,text,uuid,date,text),
  public.teacher_book_update(text,text,uuid,text,date,text,boolean),
  public.teacher_book_move(text,text,uuid,int),
  public.teacher_book_delete(text,text,uuid),
  public.book_update(text,text,uuid,text,text,text,int,text,text,text,text),
  public.student_rename(text,text,uuid,text)
to anon, authenticated;


-- ============================================================
--  2026-12-09 개정 (아래부터가 현재 운영 DB에 적용된 최신 정의입니다)
--  · 도서 단계: 새싹·나무·열매·우리고전·한국사·목록외도서 (역사·전래동화 삭제)
--  · 교사별 개인 도서(books.owner_teacher_id)와 개인 목록(teacher_lists)
--  · 교사별 자료 격리: 자기 자료 + 공용(teacher_id is null) 자료만
--  · 수업 자료 수정(material_update)
--  · 퀴즈 최종 결과(quiz_results)와 끝난 퀴즈 목록(quiz_history)
--  · 개인 목록 책 추가/삭제(book_create, book_delete)
-- ============================================================
-- ============================================================
--  ezinbook · 2026-12-09 개정
--  1) 교사별 개인 도서·목록 (books.owner_teacher_id, teacher_lists)
--  2) 교사별 자료 격리 (자기 자료 + 공용 자료만)
--  3) 수업 자료 수정 (material_update)
--  4) 퀴즈 최종 결과 (quiz_results, quiz_history)
-- ============================================================

-- ---------- 1. books: 주인 선생님 ----------
alter table public.books add column if not exists owner_teacher_id uuid references public.teachers(id) on delete cascade;
create index if not exists books_owner_idx on public.books(owner_teacher_id);

create table if not exists public.teacher_lists (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.teachers(id) on delete cascade,
  name text not null,
  seq int,
  created_at timestamptz not null default now(),
  unique (teacher_id, name)
);
alter table public.teacher_lists enable row level security;
revoke all on public.teacher_lists from anon;
revoke all on public.teacher_lists from authenticated;

-- ---------- 2. 도서 목록: 공용 + 내 개인 책만 ----------
create or replace function public.catalog(p_name text, p_code text)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  return coalesce((
    select json_agg(json_build_object(
      'id', b.id, 'stage', b.stage, 'seq', b.seq, 'title', b.title, 'author', b.author,
      'publisher', b.publisher, 'pages', b.pages, 'genre', b.genre, 'note', b.note,
      'cover_url', b.cover_url, 'link', b.link, 'isbn', b.isbn, 'source', b.source,
      'mine', (b.owner_teacher_id = t.id),
      'personal', (b.owner_teacher_id is not null),
      'material_count', (select count(*) from public.materials m
                          where m.book_id = b.id and (m.teacher_id = t.id or m.teacher_id is null)),
      'writing_count', (select count(*) from public.writings w
                          join public.classes c on c.id = w.class_id
                         where w.book_id = b.id and c.teacher_id = t.id)
    ) order by b.stage, b.seq nulls last, b.title)
    from public.books b
    where b.owner_teacher_id is null or b.owner_teacher_id = t.id), '[]'::json);
end $$;

create or replace function public.book_detail(p_name text, p_code text, p_book_id uuid)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  return (
    select json_build_object(
      'book', to_jsonb(b),
      'mine', (b.owner_teacher_id = t.id),
      'materials', coalesce((select json_agg(json_build_object(
          'id', m.id, 'title', m.title, 'kind', m.kind, 'url', m.url, 'body', m.body,
          'created_at', m.created_at, 'mine', (m.teacher_id = t.id)
        ) order by m.created_at desc)
        from public.materials m
        where m.book_id = b.id and (m.teacher_id = t.id or m.teacher_id is null)), '[]'::json)
    )
    from public.books b
    where b.id = p_book_id and (b.owner_teacher_id is null or b.owner_teacher_id = t.id));
end $$;

-- ---------- 3. 자료: 수정 ----------
create or replace function public.material_update(p_name text, p_code text, p_material_id uuid,
    p_title text, p_kind text, p_url text default '', p_body text default '')
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  if length(trim(coalesce(p_title,''))) < 1 then
    raise exception '자료 이름을 입력해 주세요.' using errcode='P0001';
  end if;
  update public.materials
     set title = trim(p_title),
         kind = coalesce(nullif(p_kind,''), 'link'),
         url = coalesce(p_url, ''),
         body = coalesce(p_body, '')
   where id = p_material_id and teacher_id = t.id;
  if not found then
    raise exception '내가 올린 자료만 고칠 수 있어요.' using errcode='P0001';
  end if;
  return json_build_object('ok', true);
end $$;

-- ---------- 4. 내 개인 목록 ----------
create or replace function public.my_lists(p_name text, p_code text)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  return coalesce((
    select json_agg(json_build_object('id', l.id, 'name', l.name, 'seq', l.seq,
        'book_count', (select count(*) from public.books b where b.owner_teacher_id = t.id and b.stage = l.name))
      order by l.seq nulls last, l.created_at)
    from public.teacher_lists l where l.teacher_id = t.id), '[]'::json);
end $$;

create or replace function public.list_create(p_name text, p_code text, p_list_name text)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; l public.teacher_lists; nm text;
begin
  t := public.t_check(p_name, p_code);
  nm := trim(coalesce(p_list_name, ''));
  if length(nm) < 1 then raise exception '목록 이름을 입력해 주세요.' using errcode='P0001'; end if;
  if nm = any (array['새싹','나무','열매','우리고전','한국사','목록외도서']) then
    raise exception '공용 단계와 같은 이름은 쓸 수 없어요. 다른 이름으로 정해 주세요.' using errcode='P0001';
  end if;
  insert into public.teacher_lists (teacher_id, name, seq)
  values (t.id, nm, coalesce((select max(seq) from public.teacher_lists where teacher_id = t.id), 0) + 1)
  on conflict (teacher_id, name) do update set name = excluded.name
  returning * into l;
  return json_build_object('id', l.id, 'name', l.name);
end $$;

create or replace function public.list_rename(p_name text, p_code text, p_list_id uuid, p_new_name text)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; l public.teacher_lists; nm text; old text;
begin
  t := public.t_check(p_name, p_code);
  select * into l from public.teacher_lists where id = p_list_id and teacher_id = t.id;
  if l.id is null then raise exception '내 목록만 고칠 수 있어요.' using errcode='P0001'; end if;
  nm := trim(coalesce(p_new_name, ''));
  if length(nm) < 1 then raise exception '목록 이름을 입력해 주세요.' using errcode='P0001'; end if;
  old := l.name;
  update public.teacher_lists set name = nm where id = l.id;
  update public.books set stage = nm where owner_teacher_id = t.id and stage = old;
  return json_build_object('ok', true, 'name', nm);
end $$;

create or replace function public.list_delete(p_name text, p_code text, p_list_id uuid)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; l public.teacher_lists; n int;
begin
  t := public.t_check(p_name, p_code);
  select * into l from public.teacher_lists where id = p_list_id and teacher_id = t.id;
  if l.id is null then raise exception '내 목록만 지울 수 있어요.' using errcode='P0001'; end if;
  select count(*) into n from public.books where owner_teacher_id = t.id and stage = l.name;
  delete from public.books where owner_teacher_id = t.id and stage = l.name;
  delete from public.teacher_lists where id = l.id;
  return json_build_object('ok', true, 'deleted_books', n);
end $$;

-- ---------- 5. 내 개인 책 추가/지우기 ----------
create or replace function public.book_create(p_name text, p_code text, p_stage text,
    p_title text, p_author text default '', p_publisher text default '', p_pages int default null,
    p_cover_url text default '', p_link text default '', p_note text default '', p_genre text default '')
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; b public.books; nm text;
begin
  t := public.t_check(p_name, p_code);
  nm := trim(coalesce(p_stage, ''));
  if length(trim(coalesce(p_title,''))) < 1 then raise exception '책 제목을 입력해 주세요.' using errcode='P0001'; end if;
  if nm = any (array['새싹','나무','열매','우리고전','한국사','목록외도서']) then
    raise exception '공용 단계에는 개인 책을 넣을 수 없어요. 내 목록을 먼저 만들어 주세요.' using errcode='P0001';
  end if;
  if not exists (select 1 from public.teacher_lists where teacher_id = t.id and name = nm) then
    raise exception '내 목록을 먼저 만들어 주세요.' using errcode='P0001';
  end if;
  insert into public.books (stage, seq, title, author, publisher, pages, cover_url, link, note, genre, source, owner_teacher_id, created_by)
  values (nm, coalesce((select max(seq) from public.books where owner_teacher_id = t.id and stage = nm), 0) + 1,
          trim(p_title), coalesce(p_author,''), coalesce(p_publisher,''), p_pages,
          coalesce(p_cover_url,''), coalesce(p_link,''), coalesce(p_note,''), coalesce(p_genre,''), 'personal', t.id, t.id)
  returning * into b;
  return json_build_object('id', b.id, 'title', b.title);
end $$;

create or replace function public.book_delete(p_name text, p_code text, p_book_id uuid)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; b public.books;
begin
  t := public.t_check(p_name, p_code);
  select * into b from public.books where id = p_book_id;
  if b.id is null then raise exception '책을 찾을 수 없습니다.' using errcode='P0001'; end if;
  if b.owner_teacher_id is distinct from t.id then
    raise exception '내가 만든 개인 목록의 책만 지울 수 있어요.' using errcode='P0001';
  end if;
  update public.writings set book_id = null, book_title = coalesce(nullif(book_title,''), b.title) where book_id = b.id;
  update public.class_books set book_id = null where book_id = b.id;
  delete from public.books where id = b.id;
  return json_build_object('ok', true);
end $$;

-- 도서 정보 수정: 공용 책은 함께, 개인 책은 주인만
drop function if exists public.book_update(text, text, uuid, text, text, text, int, text, text, text, text);
create function public.book_update(p_name text, p_code text, p_book_id uuid,
    p_title text, p_author text, p_publisher text, p_pages int, p_stage text,
    p_cover_url text, p_note text, p_link text)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; b public.books;
begin
  t := public.t_check(p_name, p_code);
  select * into b from public.books where id = p_book_id;
  if b.id is null then raise exception '책을 찾을 수 없습니다.' using errcode='P0001'; end if;
  if b.owner_teacher_id is not null and b.owner_teacher_id <> t.id then
    raise exception '다른 선생님의 개인 책은 고칠 수 없어요.' using errcode='P0001';
  end if;
  update public.books
     set title = trim(p_title), author = coalesce(p_author,''), publisher = coalesce(p_publisher,''),
         pages = p_pages, stage = coalesce(nullif(trim(p_stage),''), stage),
         cover_url = coalesce(p_cover_url,''), note = coalesce(p_note,''), link = coalesce(p_link,'')
   where id = b.id;
  return json_build_object('ok', true);
end $$;

-- ---------- 6. 학생 화면: 우리 반 선생님의 공용+개인 책만 ----------
create or replace function public.student_books(p_code text, p_name text)
returns json language plpgsql security definer
set search_path = public as $$
declare c public.classes;
begin
  c := public._class_by_code(p_code);
  return coalesce((
    select json_agg(json_build_object(
      'id', b.id, 'title', b.title, 'author', b.author, 'publisher', b.publisher,
      'pages', b.pages, 'genre', b.genre,
      'cover_url', b.cover_url, 'stage', b.stage,
      'class_count', (select count(*) from public.writings w where w.class_id = c.id and w.book_id = b.id)
    ) order by (select count(*) from public.writings w where w.class_id = c.id and w.book_id = b.id) desc, b.title)
    from public.books b
    where b.owner_teacher_id is null or b.owner_teacher_id = c.teacher_id), '[]'::json);
end $$;

create or replace function public.student_book(p_code text, p_book_id uuid)
returns json language plpgsql security definer
set search_path = public as $$
declare c public.classes;
begin
  c := public._class_by_code(p_code);
  return (
    select json_build_object(
      'id', b.id, 'title', b.title, 'author', b.author, 'publisher', b.publisher,
      'genre', b.genre, 'pages', b.pages, 'stage', b.stage, 'cover_url', b.cover_url,
      'class_count', (select count(*) from public.writings w where w.class_id = c.id and w.book_id = b.id),
      'class_readers', (select count(distinct w.student_name) from public.writings w where w.class_id = c.id and w.book_id = b.id)
    )
    from public.books b
    where b.id = p_book_id
      and (b.owner_teacher_id is null or b.owner_teacher_id = c.teacher_id));
end $$;

-- ---------- 7. 퀴즈 최종 결과 ----------
create or replace function public.quiz_results(p_name text, p_code text, p_session_id uuid)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; s public.quiz_sessions; n int;
begin
  t := public.t_check(p_name, p_code);
  select * into s from public.quiz_sessions where id = p_session_id and teacher_id = t.id;
  if s.id is null then raise exception '퀴즈를 찾을 수 없습니다.' using errcode='P0001'; end if;
  n := jsonb_array_length(s.questions);
  return json_build_object(
    'session', json_build_object(
      'id', s.id, 'title', s.title, 'status', s.status, 'class_id', s.class_id,
      'class_name', (select name from public.classes where id = s.class_id),
      'created_at', s.created_at, 'started_at', s.started_at, 'ended_at', s.ended_at,
      'question_count', n),
    'questions', coalesce((
      select json_agg(json_build_object(
        'index', i - 1,
        'q', coalesce(s.questions -> (i - 1) ->> 'q', ''),
        'choices', coalesce(s.questions -> (i - 1) -> 'choices', '[]'::jsonb),
        'answer', coalesce((s.questions -> (i - 1) ->> 'answer')::int, 0),
        'answered', (select count(*) from public.quiz_answers a where a.session_id = s.id and a.q_index = i - 1),
        'correct', (select count(*) from public.quiz_answers a where a.session_id = s.id and a.q_index = i - 1 and a.is_correct),
        'distribution', coalesce((select json_agg(json_build_object('choice', c.choice, 'n', c.n) order by c.choice)
          from (select a.choice, count(*) as n from public.quiz_answers a
                 where a.session_id = s.id and a.q_index = i - 1 group by a.choice) c), '[]'::json)
      ) order by i)
      from generate_series(1, greatest(n, 1)) i), '[]'::json),
    'players', coalesce((
      select json_agg(json_build_object(
        'id', p.id, 'name', p.name, 'score', p.score, 'joined_at', p.joined_at,
        'answered', (select count(*) from public.quiz_answers a where a.player_id = p.id),
        'correct', (select count(*) from public.quiz_answers a where a.player_id = p.id and a.is_correct),
        'answers', coalesce((select json_agg(json_build_object('q_index', a.q_index, 'choice', a.choice, 'is_correct', a.is_correct) order by a.q_index)
          from public.quiz_answers a where a.player_id = p.id), '[]'::json)
      ) order by p.score desc, p.correct desc, p.joined_at)
      from public.quiz_players p where p.session_id = s.id), '[]'::json)
  );
end $$;

create or replace function public.quiz_history(p_name text, p_code text)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  return coalesce((
    select json_agg(json_build_object(
      'id', s.id, 'title', s.title, 'status', s.status,
      'class_id', s.class_id, 'class_name', c.name,
      'question_count', jsonb_array_length(s.questions),
      'created_at', s.created_at, 'ended_at', s.ended_at,
      'players', (select count(*) from public.quiz_players p where p.session_id = s.id),
      'top_score', coalesce((select max(p.score) from public.quiz_players p where p.session_id = s.id), 0),
      'avg_score', coalesce((select round(avg(p.score)::numeric, 1) from public.quiz_players p where p.session_id = s.id), 0)
    ) order by coalesce(s.ended_at, s.created_at) desc)
    from public.quiz_sessions s join public.classes c on c.id = s.class_id
    where s.teacher_id = t.id and s.status = 'ended'), '[]'::json);
end $$;

-- ---------- 8. 권한 ----------
grant execute on function public.material_update(text, text, uuid, text, text, text, text) to anon;
grant execute on function public.my_lists(text, text) to anon;
grant execute on function public.list_create(text, text, text) to anon;
grant execute on function public.list_rename(text, text, uuid, text) to anon;
grant execute on function public.list_delete(text, text, uuid) to anon;
grant execute on function public.book_create(text, text, text, text, text, text, int, text, text, text, text) to anon;
grant execute on function public.book_delete(text, text, uuid) to anon;
grant execute on function public.quiz_results(text, text, uuid) to anon;
grant execute on function public.quiz_history(text, text) to anon;
grant execute on function public.book_update(text, text, uuid, text, text, text, int, text, text, text, text) to anon;

-- ============================================================
-- 2026-12-09 2차 개정 (아래부터가 현재 운영 DB에 적용된 최신 정의입니다)
-- · 우리고전·목록외도서 = 이지영 선생님 개인(비공개) 단계
-- · 목록 공유 여부 (teacher_lists.is_shared / books.is_shared)
-- · 선생님 계정 탈퇴(teacher_delete_account), 학생 반 나가기(student_withdraw)
-- ============================================================
-- ============================================================
--  ezinbook · 2026-12-09 (2차) 개정
--  1) 우리고전·목록외도서 → 이지영 선생님 개인(비공개) 목록
--  2) 목록 공유 여부 (teacher_lists.is_shared / books.is_shared)
--  3) 선생님 계정 탈퇴 (teacher_delete_account)
--  4) 학생 반 나가기 (student_withdraw)
-- ============================================================

-- ---------- 0. 컬럼 ----------
alter table public.books add column if not exists is_shared boolean not null default false;
alter table public.teacher_lists add column if not exists is_shared boolean not null default false;
create index if not exists books_shared_idx on public.books(owner_teacher_id, is_shared);

-- ---------- 1. 우리고전 · 목록외도서 = 이지영 선생님 개인 목록 ----------
do $$
declare tid uuid;
begin
  select id into tid from public.teachers where lower(name) = lower('이지영');
  if tid is null then
    raise exception '이지영 선생님 계정을 찾을 수 없습니다.';
  end if;
  update public.books
     set owner_teacher_id = tid, is_shared = false
   where stage in ('우리고전', '목록외도서')
     and (owner_teacher_id is null or owner_teacher_id = tid);
end $$;

-- ---------- 2. 도서 목록: 공용 + 내 것 + 다른 선생님이 공유한 것 ----------
create or replace function public.catalog(p_name text, p_code text)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  return coalesce((
    select json_agg(json_build_object(
      'id', b.id, 'stage', b.stage, 'seq', b.seq, 'title', b.title, 'author', b.author,
      'publisher', b.publisher, 'pages', b.pages, 'genre', b.genre,
      'note', case when b.owner_teacher_id is null or b.owner_teacher_id = t.id
                   then coalesce(b.note, '') else '' end,
      'cover_url', b.cover_url, 'link', b.link, 'isbn', b.isbn, 'source', b.source,
      'owner_teacher_id', b.owner_teacher_id,
      'owner_name', (select tt.name from public.teachers tt where tt.id = b.owner_teacher_id),
      'is_shared', b.is_shared,
      'mine', (b.owner_teacher_id = t.id),
      'shared_by_other', (b.owner_teacher_id is not null and b.owner_teacher_id <> t.id),
      'personal', (b.owner_teacher_id is not null),
      'material_count', (select count(*) from public.materials m
                          where m.book_id = b.id and (m.teacher_id = t.id or m.teacher_id is null)),
      'writing_count', (select count(*) from public.writings w
                          join public.classes c on c.id = w.class_id
                         where w.book_id = b.id and c.teacher_id = t.id)
    ) order by b.stage, b.seq nulls last, b.title)
    from public.books b
    where b.owner_teacher_id is null
       or b.owner_teacher_id = t.id
       or b.is_shared), '[]'::json);
end $$;

create or replace function public.book_detail(p_name text, p_code text, p_book_id uuid)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  return (
    select json_build_object(
      'book', (to_jsonb(b) - 'note') || jsonb_build_object(
        'note', case when b.owner_teacher_id is null or b.owner_teacher_id = t.id
                     then coalesce(b.note, '') else '' end),
      'mine', (b.owner_teacher_id = t.id or b.owner_teacher_id is null),
      'owner_name', (select tt.name from public.teachers tt where tt.id = b.owner_teacher_id),
      'shared_by_other', (b.owner_teacher_id is not null and b.owner_teacher_id <> t.id),
      'materials', coalesce((select json_agg(json_build_object(
          'id', m.id, 'title', m.title, 'kind', m.kind, 'url', m.url, 'body', m.body,
          'created_at', m.created_at, 'mine', (m.teacher_id = t.id)
        ) order by m.created_at desc)
        from public.materials m
        where m.book_id = b.id and (m.teacher_id = t.id or m.teacher_id is null)), '[]'::json)
    )
    from public.books b
    where b.id = p_book_id
      and (b.owner_teacher_id is null or b.owner_teacher_id = t.id or b.is_shared));
end $$;

-- ---------- 3. 내 목록: is_shared 노출 ----------
create or replace function public.my_lists(p_name text, p_code text)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  return coalesce((
    select json_agg(json_build_object('id', l.id, 'name', l.name, 'seq', l.seq,
        'is_shared', l.is_shared,
        'book_count', (select count(*) from public.books b where b.owner_teacher_id = t.id and b.stage = l.name))
      order by l.seq nulls last, l.created_at)
    from public.teacher_lists l where l.teacher_id = t.id), '[]'::json);
end $$;

drop function if exists public.list_create(text, text, text);
create function public.list_create(p_name text, p_code text, p_list_name text, p_is_shared boolean default false)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; l public.teacher_lists; nm text;
begin
  t := public.t_check(p_name, p_code);
  nm := trim(coalesce(p_list_name, ''));
  if length(nm) < 1 then raise exception '목록 이름을 입력해 주세요.' using errcode='P0001'; end if;
  if nm = any (array['새싹','나무','열매','우리고전','한국사','목록외도서']) then
    raise exception '공용 단계와 같은 이름은 쓸 수 없어요. 다른 이름으로 정해 주세요.' using errcode='P0001';
  end if;
  insert into public.teacher_lists (teacher_id, name, seq, is_shared)
  values (t.id, nm, coalesce((select max(seq) from public.teacher_lists where teacher_id = t.id), 0) + 1,
          coalesce(p_is_shared, false))
  on conflict (teacher_id, name) do update set is_shared = excluded.is_shared
  returning * into l;
  update public.books set is_shared = l.is_shared where owner_teacher_id = t.id and stage = l.name;
  return json_build_object('id', l.id, 'name', l.name, 'is_shared', l.is_shared);
end $$;

drop function if exists public.list_rename(text, text, uuid, text);
create function public.list_rename(p_name text, p_code text, p_list_id uuid,
    p_new_name text default null, p_is_shared boolean default null)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; l public.teacher_lists; nm text; old text;
begin
  t := public.t_check(p_name, p_code);
  select * into l from public.teacher_lists where id = p_list_id and teacher_id = t.id;
  if l.id is null then raise exception '내 목록만 고칠 수 있어요.' using errcode='P0001'; end if;
  old := l.name;
  nm := coalesce(nullif(trim(coalesce(p_new_name, '')), ''), old);
  if nm <> old then
    if nm = any (array['새싹','나무','열매','우리고전','한국사','목록외도서']) then
      raise exception '공용 단계와 같은 이름은 쓸 수 없어요. 다른 이름으로 정해 주세요.' using errcode='P0001';
    end if;
    if exists (select 1 from public.teacher_lists where teacher_id = t.id and name = nm and id <> l.id) then
      raise exception '같은 이름의 내 목록이 이미 있어요.' using errcode='P0001';
    end if;
    update public.teacher_lists set name = nm where id = l.id;
    update public.books set stage = nm where owner_teacher_id = t.id and stage = old;
  end if;
  if p_is_shared is not null then
    update public.teacher_lists set is_shared = p_is_shared where id = l.id;
    update public.books set is_shared = p_is_shared where owner_teacher_id = t.id and stage = nm;
  end if;
  return json_build_object('ok', true, 'name', nm,
    'is_shared', coalesce(p_is_shared, l.is_shared));
end $$;

create or replace function public.book_create(p_name text, p_code text, p_stage text,
    p_title text, p_author text default '', p_publisher text default '', p_pages int default null,
    p_cover_url text default '', p_link text default '', p_note text default '', p_genre text default '')
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; b public.books; nm text; sh boolean;
begin
  t := public.t_check(p_name, p_code);
  nm := trim(coalesce(p_stage, ''));
  if length(trim(coalesce(p_title,''))) < 1 then raise exception '책 제목을 입력해 주세요.' using errcode='P0001'; end if;
  if nm = any (array['새싹','나무','열매','우리고전','한국사','목록외도서']) then
    raise exception '공용 단계에는 개인 책을 넣을 수 없어요. 내 목록을 먼저 만들어 주세요.' using errcode='P0001';
  end if;
  select is_shared into sh from public.teacher_lists where teacher_id = t.id and name = nm;
  if not found then
    raise exception '내 목록을 먼저 만들어 주세요.' using errcode='P0001';
  end if;
  insert into public.books (stage, seq, title, author, publisher, pages, cover_url, link, note, genre, source, owner_teacher_id, is_shared, created_by)
  values (nm, coalesce((select max(seq) from public.books where owner_teacher_id = t.id and stage = nm), 0) + 1,
          trim(p_title), coalesce(p_author,''), coalesce(p_publisher,''), p_pages,
          coalesce(p_cover_url,''), coalesce(p_link,''), coalesce(p_note,''), coalesce(p_genre,''),
          'personal', t.id, coalesce(sh, false), t.id)
  returning * into b;
  return json_build_object('id', b.id, 'title', b.title);
end $$;

-- ---------- 4. 선생님 계정 탈퇴 ----------
create or replace function public.teacher_delete_account(p_name text, p_code text)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers;
  n_classes int; n_students int; n_writings int; n_books int; n_materials int; n_quizzes int; n_sessions int; n_lists int;
begin
  t := public.t_check(p_name, p_code);
  select count(*) into n_classes from public.classes where teacher_id = t.id;
  select count(*) into n_students from public.students s join public.classes c on c.id = s.class_id where c.teacher_id = t.id;
  select count(*) into n_writings from public.writings w join public.classes c on c.id = w.class_id where c.teacher_id = t.id;
  select count(*) into n_books from public.books where owner_teacher_id = t.id;
  select count(*) into n_materials from public.materials where teacher_id = t.id;
  select count(*) into n_quizzes from public.quizzes where teacher_id = t.id;
  select count(*) into n_sessions from public.quiz_sessions where teacher_id = t.id;
  select count(*) into n_lists from public.teacher_lists where teacher_id = t.id;

  delete from public.materials where teacher_id = t.id;
  delete from public.quizzes where teacher_id = t.id;
  delete from public.books where owner_teacher_id = t.id;
  delete from public.teacher_lists where teacher_id = t.id;
  delete from public.classes where teacher_id = t.id;   -- 학생·글·퀴즈·반 책 함께 삭제
  delete from public.teachers where id = t.id;

  return json_build_object('ok', true,
    'classes', n_classes, 'students', n_students, 'writings', n_writings,
    'books', n_books, 'materials', n_materials, 'quizzes', n_quizzes,
    'quiz_sessions', n_sessions, 'lists', n_lists);
end $$;

-- ---------- 5. 학생 반 나가기 ----------
create or replace function public.student_withdraw(p_code text, p_name text, p_delete_writings boolean default true)
returns json language plpgsql security definer
set search_path = public as $$
declare c public.classes; nm text; n_writings int; n_quizzes int;
begin
  c := public._class_by_code(p_code);
  nm := trim(coalesce(p_name, ''));
  if length(nm) < 1 then raise exception '이름을 입력해 주세요.' using errcode='P0001'; end if;
  if not exists (select 1 from public.students where class_id = c.id and name = nm) then
    raise exception '이 반 명단에서 내 이름을 찾을 수 없습니다.' using errcode='P0001';
  end if;
  select count(*) into n_writings from public.writings where class_id = c.id and student_name = nm;
  select count(*) into n_quizzes from public.quiz_players p
    join public.quiz_sessions s on s.id = p.session_id
   where s.class_id = c.id and p.name = nm;

  if coalesce(p_delete_writings, true) then
    delete from public.writings where class_id = c.id and student_name = nm;
  end if;
  delete from public.quiz_answers a
    using public.quiz_players p, public.quiz_sessions s
   where a.player_id = p.id and p.session_id = s.id and s.class_id = c.id and p.name = nm;
  delete from public.quiz_players p
    using public.quiz_sessions s
   where p.session_id = s.id and s.class_id = c.id and p.name = nm;
  delete from public.students where class_id = c.id and name = nm;

  return json_build_object('ok', true,
    'writings_deleted', case when coalesce(p_delete_writings, true) then n_writings else 0 end,
    'writings_kept', case when coalesce(p_delete_writings, true) then 0 else n_writings end,
    'quiz_plays', n_quizzes);
end $$;

-- ---------- 6. 권한 ----------
grant execute on function public.catalog(text, text) to anon;
grant execute on function public.book_detail(text, text, uuid) to anon;
grant execute on function public.my_lists(text, text) to anon;
grant execute on function public.list_create(text, text, text, boolean) to anon;
grant execute on function public.list_rename(text, text, uuid, text, boolean) to anon;
grant execute on function public.book_create(text, text, text, text, text, text, int, text, text, text, text) to anon;
grant execute on function public.teacher_delete_account(text, text) to anon;
grant execute on function public.student_withdraw(text, text, boolean) to anon;


-- ============================================================
-- 2026-12-09 (3) 탈퇴해도 아이들 질문·글은 보관 (work/ijiinbook/migration-2026-12-09-3.sql)
--  teachers.withdrawn_at, t_check 탈퇴 차단, teacher_delete_account 보관형,
--  student_withdraw 기본값 false
-- ============================================================
-- ============================================================
-- 2026-12-09 (3) 탈퇴해도 아이들 질문·글은 보관
--  1) teachers.withdrawn_at 추가 + 탈퇴 계정 로그인 차단
--  2) teacher_delete_account: 반·학생·글·반 책은 보관, 계정만 탈퇴 처리
--  3) student_withdraw: 기본값을 '글 남기기'로
-- ============================================================

-- ---------- 0. 컬럼 ----------
alter table public.teachers add column if not exists withdrawn_at timestamptz;

-- ---------- 1. 탈퇴 계정은 로그인 불가 ----------
create or replace function public.t_check(p_name text, p_code text)
returns public.teachers language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers;
begin
  if coalesce(trim(p_name),'') = '' or coalesce(p_code,'') = '' then
    raise exception '선생님 이름과 코드를 입력해 주세요.' using errcode = 'P0001';
  end if;
  select * into t from public.teachers where lower(name) = lower(trim(p_name));
  if t.id is null then
    raise exception '등록된 선생님을 찾을 수 없습니다.' using errcode = 'P0001';
  end if;
  if t.withdrawn_at is not null then
    raise exception '탈퇴한 계정입니다. 다시 쓰려면 관리자에게 문의해 주세요.' using errcode = 'P0001';
  end if;
  if t.code_hash <> public._hash(t.salt, p_code) then
    raise exception '선생님 코드가 맞지 않습니다.' using errcode = 'P0001';
  end if;
  return t;
end $$;

-- ---------- 2. 선생님 탈퇴: 아이들 질문·글은 보관 ----------
create or replace function public.teacher_delete_account(p_name text, p_code text)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers;
  n_classes int; n_students int; n_writings int; n_books int; n_materials int; n_quizzes int; n_sessions int; n_lists int;
  new_name text;
begin
  t := public.t_check(p_name, p_code);

  select count(*) into n_classes from public.classes where teacher_id = t.id;
  select count(*) into n_students from public.students s join public.classes c on c.id = s.class_id where c.teacher_id = t.id;
  select count(*) into n_writings from public.writings w join public.classes c on c.id = w.class_id where c.teacher_id = t.id;
  select count(*) into n_books from public.books where owner_teacher_id = t.id;
  select count(*) into n_materials from public.materials where teacher_id = t.id;
  select count(*) into n_quizzes from public.quizzes where teacher_id = t.id;
  select count(*) into n_sessions from public.quiz_sessions where teacher_id = t.id;
  select count(*) into n_lists from public.teacher_lists where teacher_id = t.id;

  -- 선생님 개인 자료만 정리
  delete from public.materials where teacher_id = t.id;
  delete from public.quizzes where teacher_id = t.id;
  delete from public.books where owner_teacher_id = t.id;
  delete from public.teacher_lists where teacher_id = t.id;

  -- 반·학생 명단·아이들 질문·글·반 책은 그대로 둔다.
  -- 계정은 탈퇴 상태로 돌리고 코드를 무작위로 바꿔 로그인을 막는다.
  new_name := t.name || ' (탈퇴 ' || to_char(now() at time zone 'Asia/Seoul', 'YYYYMMDD') || ' ' || substr(t.id::text, 1, 4) || ')';
  update public.teachers
     set name = new_name,
         withdrawn_at = now(),
         code_hash = md5(random()::text || clock_timestamp()::text),
         salt = md5(random()::text || clock_timestamp()::text),
         bio = null,
         updated_at = now()
   where id = t.id;

  return json_build_object('ok', true,
    'classes_kept', n_classes, 'students_kept', n_students, 'writings_kept', n_writings,
    'books', n_books, 'materials', n_materials, 'quizzes', n_quizzes,
    'quiz_sessions', n_sessions, 'lists', n_lists);
end $$;

-- ---------- 3. 학생 반 나가기: 글·질문은 기본으로 남김 ----------
create or replace function public.student_withdraw(p_code text, p_name text, p_delete_writings boolean default false)
returns json language plpgsql security definer
set search_path = public as $$
declare c public.classes; nm text; n_writings int; n_quizzes int;
begin
  c := public._class_by_code(p_code);
  nm := trim(coalesce(p_name, ''));
  if length(nm) < 1 then raise exception '이름을 입력해 주세요.' using errcode='P0001'; end if;
  if not exists (select 1 from public.students where class_id = c.id and name = nm) then
    raise exception '이 반 명단에서 내 이름을 찾을 수 없습니다.' using errcode='P0001';
  end if;
  select count(*) into n_writings from public.writings where class_id = c.id and student_name = nm;
  select count(*) into n_quizzes from public.quiz_players p
    join public.quiz_sessions s on s.id = p.session_id
   where s.class_id = c.id and p.name = nm;

  if coalesce(p_delete_writings, false) then
    delete from public.writings where class_id = c.id and student_name = nm;
  end if;
  delete from public.quiz_answers a
    using public.quiz_players p, public.quiz_sessions s
   where a.player_id = p.id and p.session_id = s.id and s.class_id = c.id and p.name = nm;
  delete from public.quiz_players p
    using public.quiz_sessions s
   where p.session_id = s.id and s.class_id = c.id and p.name = nm;
  delete from public.students where class_id = c.id and name = nm;

  return json_build_object('ok', true,
    'writings_deleted', case when coalesce(p_delete_writings, false) then n_writings else 0 end,
    'writings_kept', case when coalesce(p_delete_writings, false) then 0 else n_writings end,
    'quiz_plays', n_quizzes);
end $$;

grant execute on function public.t_check(text, text) to anon;
grant execute on function public.teacher_delete_account(text, text) to anon;
grant execute on function public.student_withdraw(text, text, boolean) to anon;


-- ============================================================
-- 2026-12-09 (4) 학생이 반을 나가도 아이가 쓴 질문·글은 절대 지우지 않음
--  (work/ijiinbook/migration-2026-12-09-4.sql)
--  student_withdraw: p_delete_writings 값을 무시하고 항상 글 보관
-- ============================================================
-- ============================================================
-- 2026-12-09 (4) 학생이 반을 나가도 글은 지우지 않음
--  student_withdraw: p_delete_writings와 관계없이 글은 항상 보관,
--  이름(명단)과 퀴즈 참여 기록만 정리
-- ============================================================

create or replace function public.student_withdraw(p_code text, p_name text, p_delete_writings boolean default false)
returns json language plpgsql security definer
set search_path = public as $$
declare c public.classes; nm text; n_writings int; n_quizzes int;
begin
  c := public._class_by_code(p_code);
  nm := trim(coalesce(p_name, ''));
  if length(nm) < 1 then raise exception '이름을 입력해 주세요.' using errcode='P0001'; end if;
  if not exists (select 1 from public.students where class_id = c.id and name = nm) then
    raise exception '이 반 명단에서 내 이름을 찾을 수 없습니다.' using errcode='P0001';
  end if;
  select count(*) into n_writings from public.writings where class_id = c.id and student_name = nm;
  select count(*) into n_quizzes from public.quiz_players p
    join public.quiz_sessions s on s.id = p.session_id
   where s.class_id = c.id and p.name = nm;

  -- 아이가 쓴 질문·글은 p_delete_writings 값과 관계없이 항상 보관합니다.
  delete from public.quiz_answers a
    using public.quiz_players p, public.quiz_sessions s
   where a.player_id = p.id and p.session_id = s.id and s.class_id = c.id and p.name = nm;
  delete from public.quiz_players p
    using public.quiz_sessions s
   where p.session_id = s.id and s.class_id = c.id and p.name = nm;
  delete from public.students where class_id = c.id and name = nm;

  return json_build_object('ok', true,
    'writings_deleted', 0,
    'writings_kept', n_writings,
    'quiz_plays', n_quizzes);
end $$;

grant execute on function public.student_withdraw(text, text, boolean) to anon;

-- ============================================================
-- 2026-12-09 (5) 반(그룹) 설명 · 반 정보 수정 · 지난 퀴즈 기록 삭제
--  1) classes.description: not null default ''
--  2) class_list / class_create / class_update: description 함께 반환·수정
--  3) quiz_session_delete: 선생님 소유 퀴즈 진행 기록 삭제
-- ============================================================

-- 1) 반 설명 칸 -------------------------------------------------
alter table public.classes add column if not exists description text default '';
update public.classes set description = '' where description is null;
alter table public.classes alter column description set default '';
alter table public.classes alter column description set not null;

-- 2) 반 목록: 그룹 설명(description)과 수업 요일·시간(schedule) 함께 --------
create or replace function public.class_list(p_name text, p_code text)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  return coalesce((
    select json_agg(x order by x.created_at)
    from (
      select c.id, c.name, c.join_code, coalesce(c.description,'') as description,
             coalesce(c.schedule,'') as schedule, c.created_at,
             (select count(*) from public.students s where s.class_id = c.id) as student_count,
             (select count(*) from public.writings w where w.class_id = c.id) as writing_count,
             (select count(*) from public.quiz_sessions q where q.class_id = c.id) as quiz_count
        from public.classes c
       where c.teacher_id = t.id
    ) x), '[]'::json);
end $$;

-- 반 만들기: 반 이름 · 수업 요일/시간 · 그룹 설명 -------------------------
-- (인자 순서를 요일·시간 → 설명 순으로 바꾸므로 기존 함수를 먼저 지웁니다. 데이터는 그대로)
drop function if exists public.class_create(text, text, text, text, text);
create or replace function public.class_create(p_name text, p_code text, p_class_name text,
                                               p_schedule text default '', p_description text default '')
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; c public.classes; code text; i int := 0;
begin
  t := public.t_check(p_name, p_code);
  if length(trim(coalesce(p_class_name,''))) < 1 then
    raise exception '반 이름을 입력해 주세요.' using errcode = 'P0001';
  end if;
  loop
    code := public._new_code();
    exit when not exists (select 1 from public.classes where join_code = code);
    i := i + 1;
    if i > 30 then raise exception '반 코드를 만들 수 없습니다. 다시 시도해 주세요.'; end if;
  end loop;
  insert into public.classes (teacher_id, name, join_code, schedule, description)
  values (t.id, trim(p_class_name), code, coalesce(p_schedule,''), coalesce(p_description,''))
  returning * into c;
  return json_build_object('id', c.id, 'name', c.name, 'join_code', c.join_code,
    'schedule', c.schedule, 'description', c.description);
end $$;

-- 반 정보 수정: 반 이름 · 수업 요일/시간 · 그룹 설명 (선생님 소유 검증) -----
drop function if exists public.class_update(text, text, uuid, text, text, text);
create or replace function public.class_update(p_name text, p_code text, p_class_id uuid,
                                               p_class_name text default null,
                                               p_schedule text default null,
                                               p_description text default null)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; c public.classes;
begin
  t := public.t_check(p_name, p_code);
  if not exists (select 1 from public.classes where id = p_class_id and teacher_id = t.id) then
    raise exception '반을 찾을 수 없습니다.' using errcode='P0001';
  end if;
  update public.classes
     set name = coalesce(nullif(trim(p_class_name),''), name),
         schedule = coalesce(p_schedule, schedule),
         description = coalesce(p_description, description)
   where id = p_class_id and teacher_id = t.id
  returning * into c;
  return json_build_object('id', c.id, 'name', c.name, 'join_code', c.join_code,
    'schedule', c.schedule, 'description', c.description);
end $$;

-- 3) 지난 퀴즈 기록 삭제 (선생님이 만든 퀴즈의 진행 기록만) -----------------
create or replace function public.quiz_session_delete(p_name text, p_code text, p_session_id uuid)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; s public.quiz_sessions; n_a int; n_p int;
begin
  t := public.t_check(p_name, p_code);
  select * into s from public.quiz_sessions
   where id = p_session_id
     and exists (select 1 from public.classes c where c.id = quiz_sessions.class_id and c.teacher_id = t.id);
  if s.id is null then
    raise exception '지울 수 있는 퀴즈 기록이 아니에요.' using errcode='P0001';
  end if;
  select count(*) into n_a from public.quiz_answers where session_id = s.id;
  select count(*) into n_p from public.quiz_players where session_id = s.id;
  delete from public.quiz_answers where session_id = s.id;
  delete from public.quiz_players where session_id = s.id;
  delete from public.quiz_sessions where id = s.id;
  return json_build_object('ok', true, 'answers_deleted', n_a, 'players_deleted', n_p);
end $$;

grant execute on function public.class_list(text, text) to anon;
grant execute on function public.class_create(text, text, text, text, text) to anon;
grant execute on function public.class_update(text, text, uuid, text, text, text) to anon;
grant execute on function public.quiz_session_delete(text, text, uuid) to anon;

-- ============================================================
-- 2026-12-09 (6) 읽은 책 수정에서 도서 연결(알라딘 표지 붙이기)
--   teacher_book_update 에 p_book_id 를 더함 (없으면 지금 연결 유지)
-- ============================================================


drop function if exists public.teacher_book_update(text, text, uuid, text, date, text, boolean);

create or replace function public.teacher_book_update(p_name text, p_code text, p_class_book_id uuid,
  p_title text, p_read_on date, p_writing_topic text, p_archived boolean,
  p_book_id uuid default null)
returns json language plpgsql security definer
set search_path = public as $$
declare t public.teachers; cur public.class_books; nb uuid;
begin
  t := public.t_check(p_name, p_code);
  select cb.* into cur from public.class_books cb join public.classes c on c.id = cb.class_id
   where cb.id = p_class_book_id and c.teacher_id = t.id;
  if cur.id is null then raise exception '책을 찾을 수 없습니다.' using errcode='P0001'; end if;
  if coalesce(trim(p_title), '') = '' then
    raise exception '책 제목을 넣어 주세요.' using errcode='P0001';
  end if;
  nb := cur.book_id;
  if p_book_id is not null then
    if not exists (
      select 1 from public.books b
       where b.id = p_book_id
         and (b.owner_teacher_id is null or b.owner_teacher_id = t.id or b.is_shared)
    ) then
      raise exception '연결할 책을 내 목록에서 찾을 수 없어요.' using errcode='P0001';
    end if;
    nb := p_book_id;
  end if;
  update public.class_books set
    title = trim(p_title),
    book_id = nb,
    read_on = p_read_on,
    writing_topic = coalesce(p_writing_topic, ''),
    archived = coalesce(p_archived, false)
  where id = p_class_book_id;
  return json_build_object('id', p_class_book_id, 'archived', coalesce(p_archived, false), 'book_id', nb);
end $$;

grant execute on function public.teacher_book_update(text, text, uuid, text, date, text, boolean, uuid) to anon;

-- ============================================================
-- 2026-12-09 (7) 개인 단계(목록외도서·우리고전)에 책 넣기 — book_create
--   내가 이미 책을 가진 단계에는 넣을 수 있게, 공용 단계는 그대로 막음
-- ============================================================


create or replace function public.book_create(p_name text, p_code text, p_stage text,
    p_title text, p_author text default '', p_publisher text default '', p_pages int default null,
    p_cover_url text default '', p_link text default '', p_note text default '', p_genre text default '')
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; b public.books; nm text; sh boolean; own_stage boolean;
begin
  t := public.t_check(p_name, p_code);
  nm := trim(coalesce(p_stage, ''));
  if length(trim(coalesce(p_title,''))) < 1 then raise exception '책 제목을 입력해 주세요.' using errcode='P0001'; end if;

  -- 이 단계가 내 개인 단계인가 (내가 만든 책이 하나라도 있는 단계)
  own_stage := exists (select 1 from public.books x where x.owner_teacher_id = t.id and x.stage = nm);

  select is_shared into sh from public.teacher_lists where teacher_id = t.id and name = nm;
  if not found then
    if own_stage then
      sh := false;   -- 목록외도서·우리고전처럼 이미 내 책이 들어 있는 단계
    else
      raise exception '내 목록을 먼저 만들어 주세요.' using errcode='P0001';
    end if;
  end if;

  insert into public.books (stage, seq, title, author, publisher, pages, cover_url, link, note, genre, source, owner_teacher_id, is_shared, created_by)
  values (nm, coalesce((select max(seq) from public.books where owner_teacher_id = t.id and stage = nm), 0) + 1,
          trim(p_title), coalesce(p_author,''), coalesce(p_publisher,''), p_pages,
          coalesce(p_cover_url,''), coalesce(p_link,''), coalesce(p_note,''), coalesce(p_genre,''),
          'personal', t.id, coalesce(sh, false), t.id)
  returning * into b;
  return json_build_object('id', b.id, 'title', b.title);
end $$;

grant execute on function public.book_create(text, text, text, text, text, text, int, text, text, text, text) to anon;

-- ============================================================
-- 2026-12-10 (1) 반별로 학생에게 보여줄 도서 목록 선택
--   classes.visible_stages (null/빈 배열 = 전체 노출)
-- ============================================================

alter table public.classes add column if not exists visible_stages text[] default null;
-- ---------- 1. 컬럼 ----------
alter table public.classes add column if not exists visible_stages text[] default null;

-- ---------- 2. 반 목록: visible_stages 함께 ----------
create or replace function public.class_list(p_name text, p_code text)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  return coalesce((
    select json_agg(x order by x.created_at)
    from (
      select c.id, c.name, c.join_code, coalesce(c.description,'') as description,
             coalesce(c.schedule,'') as schedule, c.created_at,
             coalesce(to_json(c.visible_stages), '[]'::json) as visible_stages,
             (select count(*) from public.students s where s.class_id = c.id) as student_count,
             (select count(*) from public.writings w where w.class_id = c.id) as writing_count,
             (select count(*) from public.quiz_sessions q where q.class_id = c.id) as quiz_count
        from public.classes c
       where c.teacher_id = t.id
    ) x), '[]'::json);
end $$;

-- ---------- 3. 반 정보 수정 (+ 학생에게 보여줄 도서 목록) ----------
drop function if exists public.class_update(text, text, uuid, text, text, text);
create or replace function public.class_update(p_name text, p_code text, p_class_id uuid,
                                               p_class_name text default null,
                                               p_schedule text default null,
                                               p_description text default null,
                                               p_visible_stages text[] default null)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; c public.classes;
begin
  t := public.t_check(p_name, p_code);
  if not exists (select 1 from public.classes where id = p_class_id and teacher_id = t.id) then
    raise exception '반을 찾을 수 없습니다.' using errcode='P0001';
  end if;
  update public.classes
     set name = coalesce(nullif(trim(p_class_name),''), name),
         schedule = coalesce(p_schedule, schedule),
         description = coalesce(p_description, description),
         visible_stages = case
           when p_visible_stages is null then visible_stages        -- 안 보내면 그대로
           when cardinality(p_visible_stages) = 0 then null          -- 빈 배열 = 전체 노출
           else p_visible_stages
         end
   where id = p_class_id and teacher_id = t.id
  returning * into c;
  return json_build_object('id', c.id, 'name', c.name, 'join_code', c.join_code,
    'schedule', c.schedule, 'description', c.description,
    'visible_stages', coalesce(to_json(c.visible_stages), '[]'::json));
end $$;

grant execute on function public.class_list(text, text) to anon;
grant execute on function public.class_update(text, text, uuid, text, text, text, text[]) to anon;

-- ---------- 4. 학생 도서 목록: 반의 visible_stages 적용 ----------
create or replace function public.student_books(p_code text, p_name text)
returns json language plpgsql security definer
set search_path = public as $$
declare c public.classes;
begin
  c := public._class_by_code(p_code);
  return coalesce((
    select json_agg(json_build_object(
      'id', b.id, 'title', b.title, 'author', b.author, 'publisher', b.publisher,
      'pages', b.pages, 'genre', b.genre,
      'cover_url', b.cover_url, 'stage', b.stage,
      'class_count', (select count(*) from public.writings w where w.class_id = c.id and w.book_id = b.id)
    ) order by (select count(*) from public.writings w where w.class_id = c.id and w.book_id = b.id) desc, b.title)
    from public.books b
    where (b.owner_teacher_id is null or b.owner_teacher_id = c.teacher_id)
      and (c.visible_stages is null
           or cardinality(c.visible_stages) = 0
           or b.stage = any(c.visible_stages))), '[]'::json);
end $$;

grant execute on function public.student_books(text, text) to anon;

-- ---------- 확인 ----------
-- select name, visible_stages from public.classes order by name;
-- select count(*) from public.books;


-- ============================================================
--  ezinbook · 2026-12-10 (3) 학생별 수업 시작일(started_on) 필터
--
--  같은 반이라도 학생마다 수업을 시작한 날이 다를 수 있어,
--  학생 화면의 '우리 반 책'을 그 학생의 started_on 이후 책만 보이게 한다.
--  - students.started_on date (기본 null = 전체 보기, 기존 학생 그대로)
--  - 한길 2026-08-27, 석주 2026-09-17 (zoom 반, 나머지는 null 유지)
--  - student_class_books(p_code, p_student_name default null)
--  - class_roster ... 'started_on' 포함
--  - student_join ... 'started_on' 포함 (학생 홈 안내 문구용)
--  - teacher_student_set_started_on(...) 교사 설정/해제
-- ============================================================

alter table public.students add column if not exists started_on date;

-- ---------- 한길·석주만 시작일 지정 ----------
update public.students
   set started_on = date '2026-08-27'
 where id = '0811ffdf-cb6a-4439-b85a-31e6ff05252f'::uuid
   and class_id = '626e9d60-2b81-4727-9925-cf748de5476f'::uuid;

update public.students
   set started_on = date '2026-09-17'
 where id = '26ea8e80-fc18-4662-a438-fc280bc70e93'::uuid
   and class_id = '626e9d60-2b81-4727-9925-cf748de5476f'::uuid;

-- ---------- 우리 반 책: 학생 시작일 이후만 ----------
-- 1인자 함수는 지우고 2인자(default null)로 하나만 남긴다.
drop function if exists public.student_class_books(text);

create or replace function public.student_class_books(p_code text, p_student_name text default null)
returns json language plpgsql security definer
set search_path = public as $$
declare c public.classes; v_started_on date;
begin
  c := public._class_by_code(p_code);
  if p_student_name is not null and length(trim(p_student_name)) > 0 then
    select s.started_on into v_started_on
      from public.students s
     where s.class_id = c.id
       and lower(trim(s.name)) = lower(trim(p_student_name))
     limit 1;
  end if;
  if exists (select 1 from public.class_books where class_id = c.id) then
    return coalesce((
      select json_agg(json_build_object(
        'id', cb.id, 'seq', cb.seq, 'read_on', cb.read_on, 'note', cb.note,
        'writing_topic', coalesce(cb.writing_topic, ''),
        'book_id', coalesce(cb.book_id, b.id), 'title', coalesce(nullif(b.title,''), cb.title),
        'author', b.author, 'publisher', b.publisher, 'pages', b.pages, 'genre', b.genre,
        'cover_url', b.cover_url, 'stage', b.stage
      ) order by cb.seq nulls last, cb.read_on nulls last, cb.title)
      from public.class_books cb left join public.books b on b.id = cb.book_id
      where cb.class_id = c.id and not cb.archived
        and (v_started_on is null or cb.read_on is null or cb.read_on >= v_started_on)), '[]'::json);
  end if;
  -- 반별 목록이 없으면 글쓰기 기록에서 읽은 책을 뽑아 씁니다.
  return coalesce((
    select json_agg(json_build_object(
      'id', b.id, 'seq', x.seq, 'read_on', x.first_date, 'note', '', 'writing_topic', '',
      'book_id', b.id, 'title', b.title, 'author', b.author, 'publisher', b.publisher,
      'pages', b.pages, 'genre', b.genre, 'cover_url', b.cover_url, 'stage', b.stage
    ) order by x.first_date nulls last, b.title)
    from (
      select w.book_id, min(coalesce(w.session_date, w.created_at::date)) as first_date,
             row_number() over (order by min(coalesce(w.session_date, w.created_at::date))) as seq
        from public.writings w
       where w.class_id = c.id and w.book_id is not null
       group by w.book_id) x
    join public.books b on b.id = x.book_id
    where (v_started_on is null or x.first_date is null or x.first_date >= v_started_on)), '[]'::json);
end $$;

grant execute on function public.student_class_books(text, text) to anon, authenticated;

-- ---------- 학생 홈: 시작일 함께 돌려주기 ----------
create or replace function public.student_join(p_code text, p_name text)
returns json language plpgsql security definer
set search_path = public as $$
declare c public.classes; t public.teachers;
begin
  c := public._class_by_code(p_code);
  if length(trim(coalesce(p_name,''))) < 1 then
    raise exception '이름을 입력해 주세요.' using errcode='P0001';
  end if;
  insert into public.students (class_id, name) values (c.id, trim(p_name))
  on conflict (class_id, name) do nothing;
  select * into t from public.teachers where id = c.teacher_id;
  return json_build_object(
    'class_id', c.id, 'class_name', c.name, 'description', c.description,
    'schedule', c.schedule, 'teacher_name', t.name,
    'started_on', (select s.started_on from public.students s
                    where s.class_id = c.id
                      and lower(trim(s.name)) = lower(trim(p_name)) limit 1),
    'writing_count', (select count(*) from public.writings w where w.class_id = c.id),
    'students', coalesce((select json_agg(s.name order by s.name) from public.students s where s.class_id = c.id), '[]'::json)
  );
end $$;

grant execute on function public.student_join(text, text) to anon, authenticated;

-- ---------- 명단: 시작일 포함 ----------
create or replace function public.class_roster(p_name text, p_code text, p_class_id uuid)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  if not exists (select 1 from public.classes where id = p_class_id and teacher_id = t.id) then
    raise exception '반을 찾을 수 없습니다.' using errcode='P0001';
  end if;
  return coalesce((
    select json_agg(json_build_object(
      'id', s.id, 'name', s.name, 'created_at', s.created_at, 'started_on', s.started_on,
      'writing_count', (select count(*) from public.writings w
                         where w.class_id = s.class_id and w.student_name = s.name)
    ) order by s.name)
    from public.students s where s.class_id = p_class_id), '[]'::json);
end $$;

grant execute on function public.class_roster(text, text, uuid) to anon, authenticated;

-- ---------- 교사: 학생 수업 시작일 설정 / 해제(null) ----------
create or replace function public.teacher_student_set_started_on(
  p_name text, p_code text, p_student_id uuid, p_started_on date)
returns json language plpgsql security definer
set search_path = public as $$
declare t public.teachers; s public.students;
begin
  t := public.t_check(p_name, p_code);
  update public.students s2
     set started_on = p_started_on
    from public.classes c
   where s2.id = p_student_id and c.id = s2.class_id and c.teacher_id = t.id
   returning s2.* into s;
  if s.id is null then raise exception '학생을 찾을 수 없습니다.' using errcode='P0001'; end if;
  return json_build_object('id', s.id, 'name', s.name, 'started_on', s.started_on);
end $$;

grant execute on function public.teacher_student_set_started_on(text, text, uuid, date) to anon, authenticated;

-- ---------- 확인 ----------
-- select name, started_on from public.students
--  where class_id = '626e9d60-2b81-4727-9925-cf748de5476f' order by name;
-- select json_array_length(public.student_class_books('ON021', '한길'));  -- 4
-- select json_array_length(public.student_class_books('ON021', '석주'));  -- 3
-- select json_array_length(public.student_class_books('ON021', '채이'));  -- 53


-- ############################################################
-- 아래는 migration-2026-12-10-5.sql 과 같은 내용입니다 (적용본).
-- ############################################################

-- ============================================================
--  ezinbook · 2026-12-10 (5) 모든 목록에서 책 추가·수정 + 전체 공유 목록 반영 체크박스
--
--  요청: "모든 목록에 추가 수정 가능하게 바꿔줘. 새싹 나무 열매 우리고전은
--        각각의 선생님들이 수정 가능하지만 전체 공유파일에서 변경여부는
--        선택가능 체크박스 만들어줘"
--
--  바뀌는 것
--   1) teacher_hidden_books — 선생님별로 '내 화면에서 가린' 책 목록.
--      공용 책을 내 식으로 고치면 원본은 모든 선생님께 그대로 두고,
--      내 화면에서만 내 수정본으로 바꿔 보여 준다.
--   2) catalog(p_name, p_code) — 내가 가린 책은 내 목록에서 빠진다.
--      student_books(p_code, p_name) — 내 반 학생 화면에서도 빠진다.
--   3) 우리고전을 이지영 선생님의 '내 목록'으로 등록(seq 4, 나만 보기)
--      → ＋ 이 목록에 책 추가 / 이름·공유 설정 / 목록 지우기 세 버튼.
--   4) book_create(..., p_apply_common boolean default false)
--      · 새싹·나무·열매 같은 공용 단계에도 책을 넣을 수 있다.
--      · p_apply_common = true  → 전체 공유 목록에 추가
--          (내 목록이면 owner=나, is_shared=true / 공용 단계면 owner=null, source='common')
--      · p_apply_common = false → 내 화면에만 추가(owner=나, is_shared=false)
--   5) book_update(..., p_apply_common boolean default null)
--      · 내 책        → 그대로 고침. true면 is_shared=true (다른 선생님도 열람)
--      · 공용 책      → true/미지정(null)이면 원본을 함께 고침(예전 동작)
--                       false면 내 개인 책을 새로 만들어 원본을 내 화면에서 가림
--                       + 내 반의 class_books·writings·materials·quizzes를 새 책으로 옮김
--      · 남이 공유한 책 → true면 거절(그 선생님 책은 건드리지 않음), false면 내 개인 책으로
--   6) book_delete — 내 책은 지우고, 공용·공유 책은 내 목록에서만 가린다(에러 없이).
--
--  되돌리기
--    drop table if exists public.teacher_hidden_books;
--    delete from public.teacher_lists
--     where name = '우리고전'
--       and teacher_id = (select id from public.teachers where name = '이지영');
--    (그 뒤 4)~6) 함수는 2026-12-09 (7) / 2026-12-08 2차 정의로 되돌린다)
-- ============================================================

-- ---------- 1. 선생님별로 가린 책 ----------
create table if not exists public.teacher_hidden_books (
  teacher_id uuid not null references public.teachers(id) on delete cascade,
  book_id    uuid not null references public.books(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (teacher_id, book_id)
);

alter table public.teacher_hidden_books enable row level security;
revoke all on public.teacher_hidden_books from anon;
revoke all on public.teacher_hidden_books from authenticated;

-- ---------- 2. '우리고전'을 이지영 선생님의 내 목록으로 ----------
insert into public.teacher_lists (teacher_id, name, seq, is_shared)
select t.id, '우리고전',
       coalesce((select max(l.seq) from public.teacher_lists l where l.teacher_id = t.id), 0) + 1,
       false
  from public.teachers t
 where t.name = '이지영'
on conflict (teacher_id, name) do nothing;

-- 우리고전 11권은 지영님 개인 자료 — 목록과 같은 상태(나만 보기)로 맞춘다
update public.books b
   set is_shared = false
  from public.teachers t
 where t.name = '이지영'
   and b.owner_teacher_id = t.id
   and b.stage = '우리고전'
   and b.is_shared is distinct from false;

-- ---------- 3. catalog: 내가 가린 책은 내 목록에서 빠진다 ----------
create or replace function public.catalog(p_name text, p_code text)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  return coalesce((
    select json_agg(json_build_object(
      'id', b.id, 'stage', b.stage, 'seq', b.seq, 'title', b.title, 'author', b.author,
      'publisher', b.publisher, 'pages', b.pages, 'genre', b.genre,
      'note', case when b.owner_teacher_id is null or b.owner_teacher_id = t.id
                   then coalesce(b.note, '') else '' end,
      'cover_url', b.cover_url, 'link', b.link, 'isbn', b.isbn, 'source', b.source,
      'owner_teacher_id', b.owner_teacher_id,
      'owner_name', (select tt.name from public.teachers tt where tt.id = b.owner_teacher_id),
      'is_shared', b.is_shared,
      'mine', (b.owner_teacher_id = t.id),
      'shared_by_other', (b.owner_teacher_id is not null and b.owner_teacher_id <> t.id),
      'personal', (b.owner_teacher_id is not null),
      'material_count', (select count(*) from public.materials m
                          where m.book_id = b.id and (m.teacher_id = t.id or m.teacher_id is null)),
      'writing_count', (select count(*) from public.writings w
                          join public.classes c on c.id = w.class_id
                         where w.book_id = b.id and c.teacher_id = t.id)
    ) order by b.stage, b.seq nulls last, b.title)
    from public.books b
    where (b.owner_teacher_id is null
        or b.owner_teacher_id = t.id
        or b.is_shared)
      and not exists (select 1 from public.teacher_hidden_books hb
                       where hb.teacher_id = t.id and hb.book_id = b.id)), '[]'::json);
end $$;

-- ---------- 4. student_books: 선생님이 가린 책은 학생 화면에서도 빠진다 ----------
create or replace function public.student_books(p_code text, p_name text)
returns json language plpgsql security definer
set search_path = public as $$
declare c public.classes;
begin
  c := public._class_by_code(p_code);
  return coalesce((
    select json_agg(json_build_object(
      'id', b.id, 'title', b.title, 'author', b.author, 'publisher', b.publisher,
      'pages', b.pages, 'genre', b.genre,
      'cover_url', b.cover_url, 'stage', b.stage,
      'class_count', (select count(*) from public.writings w where w.class_id = c.id and w.book_id = b.id)
    ) order by (select count(*) from public.writings w where w.class_id = c.id and w.book_id = b.id) desc, b.title)
    from public.books b
    where (b.owner_teacher_id is null or b.owner_teacher_id = c.teacher_id)
      and (c.visible_stages is null
           or cardinality(c.visible_stages) = 0
           or b.stage = any(c.visible_stages))
      and not exists (select 1 from public.teacher_hidden_books hb
                       where hb.teacher_id = c.teacher_id and hb.book_id = b.id)), '[]'::json);
end $$;

-- ---------- 5. book_create: 모든 단계에 추가 + 전체 공유 반영 여부 ----------
drop function if exists public.book_create(text, text, text, text, text, text, int, text, text, text, text);

create function public.book_create(p_name text, p_code text, p_stage text,
    p_title text, p_author text default '', p_publisher text default '', p_pages int default null,
    p_cover_url text default '', p_link text default '', p_note text default '', p_genre text default '',
    p_apply_common boolean default false)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; b public.books; nm text;
  own_stage boolean; in_lists boolean; known boolean;
begin
  t := public.t_check(p_name, p_code);
  nm := trim(coalesce(p_stage, ''));
  if length(trim(coalesce(p_title,''))) < 1 then raise exception '책 제목을 입력해 주세요.' using errcode='P0001'; end if;

  -- 이 단계가 내 목록인가 / 내 책이 이미 있는 단계인가 / 공용 단계인가
  in_lists := exists (select 1 from public.teacher_lists where teacher_id = t.id and name = nm);
  own_stage := exists (select 1 from public.books x where x.owner_teacher_id = t.id and x.stage = nm);
  known := in_lists or own_stage
        or exists (select 1 from public.books x where x.stage = nm);
  if not known then
    raise exception '내 목록을 먼저 만들어 주세요.' using errcode='P0001';
  end if;

  if coalesce(p_apply_common, false) and in_lists then
    -- 내 목록의 책인데 전체 공유 목록에도 반영 → 내 책으로 두고 공유만 켠다
    insert into public.books (stage, seq, title, author, publisher, pages, cover_url, link, note, genre, source, owner_teacher_id, is_shared, created_by)
    values (nm, coalesce((select max(seq) from public.books where owner_teacher_id = t.id and stage = nm), 0) + 1,
            trim(p_title), coalesce(p_author,''), coalesce(p_publisher,''), p_pages,
            coalesce(p_cover_url,''), coalesce(p_link,''), coalesce(p_note,''), coalesce(p_genre,''),
            'personal', t.id, true, t.id)
    returning * into b;
  elsif coalesce(p_apply_common, false) then
    -- 공용 단계(새싹·나무·열매)에 모두 함께 보는 책으로 추가
    insert into public.books (stage, seq, title, author, publisher, pages, cover_url, link, note, genre, source, owner_teacher_id, is_shared, created_by)
    values (nm, coalesce((select max(seq) from public.books where stage = nm and owner_teacher_id is null), 0) + 1,
            trim(p_title), coalesce(p_author,''), coalesce(p_publisher,''), p_pages,
            coalesce(p_cover_url,''), coalesce(p_link,''), coalesce(p_note,''), coalesce(p_genre,''),
            'common', null, true, t.id)
    returning * into b;
  else
    -- 내 화면에만 추가
    insert into public.books (stage, seq, title, author, publisher, pages, cover_url, link, note, genre, source, owner_teacher_id, is_shared, created_by)
    values (nm, coalesce((select max(seq) from public.books where owner_teacher_id = t.id and stage = nm), 0) + 1,
            trim(p_title), coalesce(p_author,''), coalesce(p_publisher,''), p_pages,
            coalesce(p_cover_url,''), coalesce(p_link,''), coalesce(p_note,''), coalesce(p_genre,''),
            'personal', t.id, false, t.id)
    returning * into b;
  end if;

  return json_build_object('id', b.id, 'title', b.title,
    'owner_teacher_id', b.owner_teacher_id, 'is_shared', b.is_shared);
end $$;

grant execute on function public.book_create(text, text, text, text, text, text, int, text, text, text, text, boolean) to anon;

-- ---------- 6. book_update: 고치기 + 전체 공유 반영 여부 ----------
drop function if exists public.book_update(text, text, uuid, text, text, text, int, text, text, text, text);

create function public.book_update(p_name text, p_code text, p_book_id uuid,
    p_title text, p_author text, p_publisher text, p_pages int, p_stage text,
    p_cover_url text, p_note text, p_link text, p_apply_common boolean default null)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; b public.books; nb public.books; nm text;
begin
  t := public.t_check(p_name, p_code);
  select * into b from public.books where id = p_book_id;
  if b.id is null then raise exception '책을 찾을 수 없습니다.' using errcode='P0001'; end if;
  if not (b.owner_teacher_id is null or b.owner_teacher_id = t.id or b.is_shared) then
    raise exception '이 책은 고칠 수 없어요.' using errcode='P0001';
  end if;
  nm := coalesce(nullif(trim(coalesce(p_stage,'')), ''), b.stage);

  -- (1) 내 책 — 그대로 고친다. 체크했으면 다른 선생님도 볼 수 있게 공유
  if b.owner_teacher_id = t.id then
    update public.books
       set title = trim(p_title), author = coalesce(p_author,''), publisher = coalesce(p_publisher,''),
           pages = p_pages, stage = nm,
           cover_url = coalesce(p_cover_url,''), note = coalesce(p_note,''), link = coalesce(p_link,''),
           is_shared = case when p_apply_common is true then true else is_shared end
     where id = b.id
    returning * into nb;
    return json_build_object('ok', true, 'id', nb.id, 'changed_copy', false, 'is_shared', nb.is_shared);
  end if;

  -- (2) 공용 책을 함께 고치기 (체크했거나, 예전 화면처럼 아무 값도 안 보냈을 때)
  if b.owner_teacher_id is null and p_apply_common is not false then
    update public.books
       set title = trim(p_title), author = coalesce(p_author,''), publisher = coalesce(p_publisher,''),
           pages = p_pages, stage = nm,
           cover_url = coalesce(p_cover_url,''), note = coalesce(p_note,''), link = coalesce(p_link,''),
           is_shared = true
     where id = b.id
    returning * into nb;
    return json_build_object('ok', true, 'id', nb.id, 'changed_copy', false, 'is_shared', true);
  end if;

  -- (3) 다른 선생님이 공유한 책은 전체 공유 목록에서 직접 고칠 수 없다
  if b.owner_teacher_id is not null and p_apply_common is true then
    raise exception '다른 선생님이 공유한 책은 전체 공유 목록에서 직접 고칠 수 없어요. 체크를 풀면 내 화면에만 저장돼요.' using errcode='P0001';
  end if;

  -- (4) 공용·공유 책을 내 화면에서만 고치기 → 내 개인 책으로 새로 만들고 원본은 가린다
  insert into public.books (stage, seq, title, author, publisher, pages, cover_url, link, note, genre, isbn,
                            source, owner_teacher_id, is_shared, created_by)
  values (nm, b.seq, trim(p_title), coalesce(p_author,''), coalesce(p_publisher,''), p_pages,
          coalesce(p_cover_url,''), coalesce(p_link,''), coalesce(p_note,''), coalesce(b.genre,''), b.isbn,
          'personal', t.id, false, t.id)
  returning * into nb;

  insert into public.teacher_hidden_books (teacher_id, book_id) values (t.id, b.id)
  on conflict do nothing;

  -- 내 반·내 자료·내 퀴즈는 새 책을 가리키게 옮긴다 (다른 선생님 것은 그대로)
  update public.class_books cb set book_id = nb.id
    from public.classes c
   where cb.class_id = c.id and c.teacher_id = t.id and cb.book_id = b.id;
  update public.writings w set book_id = nb.id
    from public.classes c
   where w.class_id = c.id and c.teacher_id = t.id and w.book_id = b.id;
  update public.materials set book_id = nb.id where book_id = b.id and teacher_id = t.id;
  update public.quizzes set book_id = nb.id where book_id = b.id and teacher_id = t.id;

  return json_build_object('ok', true, 'id', nb.id, 'changed_copy', true,
    'hidden_book_id', b.id, 'is_shared', false);
end $$;

grant execute on function public.book_update(text, text, uuid, text, text, text, int, text, text, text, text, boolean) to anon;

-- ---------- 7. book_delete: 내 책은 지우고, 공용·공유 책은 내 목록에서만 가린다 ----------
create or replace function public.book_delete(p_name text, p_code text, p_book_id uuid)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; b public.books;
begin
  t := public.t_check(p_name, p_code);
  select * into b from public.books where id = p_book_id;
  if b.id is null then raise exception '책을 찾을 수 없습니다.' using errcode='P0001'; end if;

  if b.owner_teacher_id = t.id then
    update public.writings set book_id = null, book_title = coalesce(nullif(book_title,''), b.title) where book_id = b.id;
    update public.class_books set book_id = null where book_id = b.id;
    delete from public.books where id = b.id;
    return json_build_object('ok', true, 'deleted', true, 'hidden', false);
  end if;

  if b.owner_teacher_id is null or b.is_shared then
    insert into public.teacher_hidden_books (teacher_id, book_id) values (t.id, b.id)
    on conflict do nothing;
    return json_build_object('ok', true, 'deleted', false, 'hidden', true);
  end if;

  raise exception '내가 만든 개인 목록의 책만 지울 수 있어요.' using errcode='P0001';
end $$;

grant execute on function public.book_delete(text, text, uuid) to anon;

-- ---------- 8. 확인 ----------
-- select l.name, l.seq, l.is_shared,
--        (select count(*) from public.books b where b.owner_teacher_id = l.teacher_id and b.stage = l.name) as books
--   from public.teacher_lists l join public.teachers t on t.id = l.teacher_id
--  where t.name = '이지영' order by l.seq;            -- 시리즈 도서 1 · 한국사 2 · 지정도서 외 3 · 우리고전 4
-- select count(*) from public.books;                  -- 233
-- select count(*) from public.teacher_hidden_books;    -- 0
-- select json_array_length(public.catalog('이지영','362020'));  -- 233

-- ============================================================
--  ezinbook · 2026-12-10 (6) 글쓰기 수정본에 "어떤 선생님 코멘트 뒤에 고쳐 썼는지"
--  아래는 migration-2026-12-10-6.sql 과 같은 내용입니다 (적용본).
--   1) writings.comment_history jsonb — 코멘트를 남길 때마다 {comment, commented_at} 쌓기
--   2) 기존 코멘트 1회 백필
--   3) writing_comment: 새 코멘트일 때만 comment_history에 한 줄 append
--   4) writing_versions: teacher_comment·commented_at·created_at·comment_history 함께 반환
-- ============================================================

-- ---------- 1. writings 새 칸 ----------
alter table public.writings
  add column if not exists comment_history jsonb not null default '[]'::jsonb;

-- ---------- 2. 기존 코멘트 백필 (한 번만) ----------
update public.writings
   set comment_history = jsonb_build_array(jsonb_build_object(
         'comment', teacher_comment,
         'commented_at', coalesce(commented_at, updated_at)))
 where length(trim(coalesce(teacher_comment, ''))) > 0
   and (comment_history is null or comment_history = '[]'::jsonb);

-- ---------- 3. 교사 코멘트: 남길 때마다 이력에 쌓기 ----------
create or replace function public.writing_comment(p_name text, p_code text, p_writing_id uuid, p_comment text)
returns json language plpgsql security definer
set search_path = public as $$
declare t public.teachers; w public.writings;
        nc text; nh jsonb;
begin
  t := public.t_check(p_name, p_code);
  select x.* into w
    from public.writings x join public.classes c on c.id = x.class_id
   where x.id = p_writing_id and c.teacher_id = t.id;
  if w.id is null then raise exception '글을 찾을 수 없습니다.' using errcode='P0001'; end if;
  if w.kind <> '글쓰기' then
    raise exception '선생님 코멘트는 글쓰기에만 남길 수 있어요.' using errcode='P0001';
  end if;

  nc := trim(coalesce(p_comment, ''));
  nh := coalesce(w.comment_history, '[]'::jsonb);

  -- 빈 값(지우기)이거나 지금 코멘트와 같은 글이면 이력은 그대로,
  -- 새 코멘트(또는 고쳐 쓴 코멘트)일 때만 한 줄 남깁니다.
  if length(nc) > 0 and nc is distinct from trim(coalesce(w.teacher_comment, '')) then
    nh := nh || jsonb_build_array(jsonb_build_object('comment', nc, 'commented_at', now()));
  end if;

  update public.writings
     set teacher_comment = nc,
         commented_at = case when length(nc) = 0 then null else now() end,
         comment_history = nh
   where id = w.id
  returning * into w;
  return json_build_object('id', w.id, 'teacher_comment', w.teacher_comment,
                           'commented_at', w.commented_at,
                           'comment_history', coalesce(w.comment_history, '[]'::jsonb));
end $$;

-- ---------- 4. 글쓰기 수정본 이력 (코멘트 이력 포함) ----------
create or replace function public.writing_versions(p_name text, p_code text, p_writing_id uuid)
returns json language plpgsql security definer
set search_path = public as $$
declare t public.teachers; w public.writings;
begin
  t := public.t_check(p_name, p_code);
  select x.* into w from public.writings x join public.classes c on c.id = x.class_id
   where x.id = p_writing_id and c.teacher_id = t.id;
  if w.id is null then raise exception '글을 찾을 수 없습니다.' using errcode='P0001'; end if;
  return json_build_object(
    'id', w.id,
    'student_name', w.student_name,
    'book_title', coalesce(nullif(w.book_title,''), ''),
    'session_date', w.session_date,
    'version', w.version, 'topic', coalesce(w.topic,''), 'content', w.content,
    'page', coalesce(w.page,''), 'updated_at', w.updated_at, 'created_at', w.created_at,
    'teacher_comment', coalesce(w.teacher_comment,''), 'commented_at', w.commented_at,
    'comment_history', coalesce(w.comment_history, '[]'::jsonb),
    'versions', coalesce(w.versions, '[]'::jsonb)
  );
end $$;

-- ---------- 5. 확인 ----------
-- select count(*) filter (where jsonb_array_length(comment_history) > 0) as with_comment_history,
--        count(*) filter (where version > 1) as multi_version
--   from public.writings;

-- ============================================================
--  아래는 migration-2026-12-10-7.sql 과 같은 내용입니다 (적용본).
-- ============================================================

-- ============================================================
--  인문고전 북클럽 · 2026-12-10 (7)
--  "공용 목록은 나에게만 권한을 줘 / 내가 추가한 책은 전체 보이게 하되
--   내가 추가했다고 보일지 그대로 목록추가일지 고르게 해줘 / 목록 순서도 수정 가능하게"
--
--  바뀌는 것
--   1) teachers.is_admin — 대표 선생님(이지영)만 true. 공용 목록(새싹·나무·열매의
--      기본 책)을 직접 넣고·고치고·지우는 권한은 이지영 선생님에게만 있다.
--      새로 등록하는 선생님은 기본 false → 공용 원본은 건드릴 수 없다.
--   2) teachers.list_order jsonb + teacher_list_order_save()
--      — 목록(단계) 순서를 선생님마다 저장한다. viewCatalog 의 칩 순서와
--        책 수정 창의 단계 목록이 이 순서를 따른다.
--   3) teacher_login — is_admin, list_order 를 함께 돌려준다.
--   4) book_create(..., p_share_mode) — 책을 넣을 때 공유 방식 3가지
--        'teacher' 내 이름으로 공유 (owner=나, is_shared=true)
--        'common'  이름 없이 기본 공용 목록에 추가 (owner=null, source='common')  ← 대표 선생님만
--        'private' 나만 보기 (owner=나, is_shared=false)
--      p_share_mode 를 안 보내는 예전 화면은 p_apply_common 으로 예전처럼 동작한다.
--   5) book_update(..., p_share_mode) — 고칠 때도 같은 3가지
--        · 내 책   : 'common' 이면 이름 없는 공용 책으로 바꾼다(대표 선생님만)
--        · 공용 책 : 'common'(또는 예전 화면) 이면 원본을 함께 고친다(대표 선생님만).
--                    권한이 없는 선생님이 보내면 원본은 그대로 두고 내 개인 책으로만 저장.
--        · 남이 공유한 책 : 'teacher'/'common' 은 거절, 내 화면에만 저장.
--      이름 없이 기본 목록에 넣는 책은 수업 메모를 남기지 않는다(공용 책 메모는
--      모든 선생님께 보이므로). 메모가 지워지면 note_cleared=true 로 알려 준다.
--   6) book_delete(..., p_mode) — 'delete' 면 공용 책도 완전히 지운다(대표 선생님만).
--      권한이 없는 선생님과 기본값(null)은 예전처럼 내 화면에서만 가린다.
--
--  되돌리기
--    alter table public.teachers drop column if exists is_admin;
--    alter table public.teachers drop column if exists list_order;
--    drop function if exists public.teacher_list_order_save(text,text,jsonb);
--    (그 뒤 4)~6) 함수는 migration-2026-12-10-5.sql 의 정의로 되돌린다)
-- ============================================================

-- ---------- 1. 대표 선생님 표시 ----------
alter table public.teachers add column if not exists is_admin boolean not null default false;

update public.teachers set is_admin = true  where name = '이지영' and is_admin is not true;
update public.teachers set is_admin = false where name is distinct from '이지영' and is_admin is true;

-- ---------- 2. 목록 순서 ----------
alter table public.teachers add column if not exists list_order jsonb;

create or replace function public.teacher_list_order_save(p_name text, p_code text, p_order jsonb)
returns json language plpgsql security definer
set search_path = public as $$
declare t public.teachers; arr jsonb;
begin
  t := public.t_check(p_name, p_code);
  if p_order is null or jsonb_typeof(p_order) <> 'array' then
    raise exception '목록 순서를 다시 확인해 주세요.' using errcode='P0001';
  end if;
  -- 문자열만, 빈 이름은 빼고, 같은 이름은 처음 자리만 남긴다
  select coalesce(jsonb_agg(nm order by first_ord), '[]'::jsonb) into arr
    from (
      select trim(e.el) as nm, min(e.ord) as first_ord
        from jsonb_array_elements_text(p_order) with ordinality as e(el, ord)
       where length(trim(e.el)) > 0
       group by trim(e.el)
    ) g;
  update public.teachers set list_order = arr, updated_at = now() where id = t.id;
  return json_build_object('ok', true, 'list_order', arr);
end $$;

grant execute on function public.teacher_list_order_save(text, text, jsonb) to anon, authenticated;

-- ---------- 3. 로그인하면 권한·목록 순서도 함께 ----------
create or replace function public.teacher_login(p_name text, p_code text)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  return json_build_object('id', t.id, 'name', t.name, 'bio', t.bio, 'created_at', t.created_at,
    'is_admin', coalesce(t.is_admin, false), 'list_order', t.list_order);
end $$;

-- ---------- 4. 책 넣기: 공유 방식 3가지 ----------
drop function if exists public.book_create(text, text, text, text, text, text, int, text, text, text, text, boolean);
drop function if exists public.book_create(text, text, text, text, text, text, int, text, text, text, text);

create function public.book_create(p_name text, p_code text, p_stage text,
    p_title text, p_author text default '', p_publisher text default '', p_pages int default null,
    p_cover_url text default '', p_link text default '', p_note text default '', p_genre text default '',
    p_apply_common boolean default false, p_share_mode text default null)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; b public.books; nm text; md text;
  own_stage boolean; in_lists boolean; known boolean; admin boolean;
begin
  t := public.t_check(p_name, p_code);
  admin := coalesce(t.is_admin, false);
  nm := trim(coalesce(p_stage, ''));
  if length(trim(coalesce(p_title,''))) < 1 then raise exception '책 제목을 입력해 주세요.' using errcode='P0001'; end if;

  -- 이 단계가 내 목록인가 / 내 책이 이미 있는 단계인가 / 공용 단계인가
  in_lists := exists (select 1 from public.teacher_lists where teacher_id = t.id and name = nm);
  own_stage := exists (select 1 from public.books x where x.owner_teacher_id = t.id and x.stage = nm);
  known := in_lists or own_stage
        or exists (select 1 from public.books x where x.stage = nm);
  if not known then
    raise exception '내 목록을 먼저 만들어 주세요.' using errcode='P0001';
  end if;

  -- 공유 방식: 안 보내면 예전 값(p_apply_common)으로 정한다
  md := lower(trim(coalesce(p_share_mode, '')));
  if md = '' then
    md := case when coalesce(p_apply_common, false)
                 then (case when in_lists then 'teacher' else 'common' end)
                 else 'private' end;
  end if;
  if md not in ('private', 'teacher', 'common') then
    raise exception '공유 방식을 다시 골라 주세요.' using errcode='P0001';
  end if;

  if md = 'common' then
    if not admin then
      raise exception '공용 목록을 직접 고치는 건 대표 선생님(이지영)만 할 수 있어요. 내 이름으로 공유하거나 나만 보기로 넣어 주세요.' using errcode='P0001';
    end if;
    if in_lists then
      raise exception '이름 없이 기본 목록에 넣는 건 새싹·나무·열매 같은 공용 단계에서만 할 수 있어요.' using errcode='P0001';
    end if;
    insert into public.books (stage, seq, title, author, publisher, pages, cover_url, link, note, genre, source, owner_teacher_id, is_shared, created_by)
    values (nm, coalesce((select max(seq) from public.books where stage = nm and owner_teacher_id is null), 0) + 1,
            trim(p_title), coalesce(p_author,''), coalesce(p_publisher,''), p_pages,
            coalesce(p_cover_url,''), coalesce(p_link,''), '', coalesce(p_genre,''),
            'common', null, true, t.id)
    returning * into b;
  elsif md = 'teacher' then
    insert into public.books (stage, seq, title, author, publisher, pages, cover_url, link, note, genre, source, owner_teacher_id, is_shared, created_by)
    values (nm, coalesce((select max(seq) from public.books where owner_teacher_id = t.id and stage = nm), 0) + 1,
            trim(p_title), coalesce(p_author,''), coalesce(p_publisher,''), p_pages,
            coalesce(p_cover_url,''), coalesce(p_link,''), coalesce(p_note,''), coalesce(p_genre,''),
            'personal', t.id, true, t.id)
    returning * into b;
  else
    insert into public.books (stage, seq, title, author, publisher, pages, cover_url, link, note, genre, source, owner_teacher_id, is_shared, created_by)
    values (nm, coalesce((select max(seq) from public.books where owner_teacher_id = t.id and stage = nm), 0) + 1,
            trim(p_title), coalesce(p_author,''), coalesce(p_publisher,''), p_pages,
            coalesce(p_cover_url,''), coalesce(p_link,''), coalesce(p_note,''), coalesce(p_genre,''),
            'personal', t.id, false, t.id)
    returning * into b;
  end if;

  return json_build_object('id', b.id, 'title', b.title, 'owner_teacher_id', b.owner_teacher_id,
    'is_shared', b.is_shared, 'share_mode', md,
    'note_cleared', (md = 'common' and length(trim(coalesce(p_note,''))) > 0));
end $$;

grant execute on function public.book_create(text, text, text, text, text, text, int, text, text, text, text, boolean, text) to anon, authenticated;

-- ---------- 5. 책 고치기: 공유 방식 3가지 ----------
drop function if exists public.book_update(text, text, uuid, text, text, text, int, text, text, text, text, boolean);
drop function if exists public.book_update(text, text, uuid, text, text, text, int, text, text, text, text);

create function public.book_update(p_name text, p_code text, p_book_id uuid,
    p_title text, p_author text, p_publisher text, p_pages int, p_stage text,
    p_cover_url text, p_note text, p_link text, p_apply_common boolean default null,
    p_share_mode text default null)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; b public.books; nb public.books; nm text; md text;
  admin boolean; note_lost boolean;
begin
  t := public.t_check(p_name, p_code);
  admin := coalesce(t.is_admin, false);
  select * into b from public.books where id = p_book_id;
  if b.id is null then raise exception '책을 찾을 수 없습니다.' using errcode='P0001'; end if;
  if not (b.owner_teacher_id is null or b.owner_teacher_id = t.id or b.is_shared) then
    raise exception '이 책은 고칠 수 없어요.' using errcode='P0001';
  end if;
  nm := coalesce(nullif(trim(coalesce(p_stage,'')), ''), b.stage);
  md := lower(trim(coalesce(p_share_mode, '')));
  note_lost := length(trim(coalesce(p_note,''))) > 0;

  -- (1) 내 책 — 그대로 고친다. 'common' 이면 이름 없는 공용 책으로 넘긴다.
  if b.owner_teacher_id = t.id then
    if md = 'common' then
      if not admin then
        raise exception '공용 목록을 직접 고치는 건 대표 선생님(이지영)만 할 수 있어요.' using errcode='P0001';
      end if;
      if exists (select 1 from public.teacher_lists where teacher_id = t.id and name = nm) then
        raise exception '이름 없이 기본 목록에 넣는 건 새싹·나무·열매 같은 공용 단계에서만 할 수 있어요.' using errcode='P0001';
      end if;
      update public.books
         set title = trim(p_title), author = coalesce(p_author,''), publisher = coalesce(p_publisher,''),
             pages = p_pages, stage = nm,
             cover_url = coalesce(p_cover_url,''), note = '', link = coalesce(p_link,''),
             owner_teacher_id = null, is_shared = true, source = 'common'
       where id = b.id
      returning * into nb;
      return json_build_object('ok', true, 'id', nb.id, 'changed_copy', false, 'is_shared', true,
        'share_mode', 'common', 'note_cleared', note_lost);
    end if;

    update public.books
       set title = trim(p_title), author = coalesce(p_author,''), publisher = coalesce(p_publisher,''),
           pages = p_pages, stage = nm,
           cover_url = coalesce(p_cover_url,''), note = coalesce(p_note,''), link = coalesce(p_link,''),
           is_shared = case md
                         when 'teacher' then true
                         when 'private' then false
                         else (case when p_apply_common is true then true else is_shared end)
                       end
     where id = b.id
    returning * into nb;
    return json_build_object('ok', true, 'id', nb.id, 'changed_copy', false, 'is_shared', nb.is_shared,
      'share_mode', case md when '' then (case when nb.is_shared then 'teacher' else 'private' end) else md end,
      'note_cleared', false);
  end if;

  -- (2) 공용 책(주인 없음) — 원본을 함께 고칠지 정한다
  if b.owner_teacher_id is null then
    if md = 'common' or (md = '' and p_apply_common is not false) then
      if not admin then
        if md = 'common' then
          raise exception '공용 목록을 직접 고치는 건 대표 선생님(이지영)만 할 수 있어요. 내 화면에서만 고치려면 나만 보기를 골라 주세요.' using errcode='P0001';
        end if;
        md := 'private';   -- 예전 화면이 보낸 요청은 원본을 건드리지 않고 내 책으로만
      else
        update public.books
           set title = trim(p_title), author = coalesce(p_author,''), publisher = coalesce(p_publisher,''),
               pages = p_pages, stage = nm,
               cover_url = coalesce(p_cover_url,''), note = coalesce(p_note,''), link = coalesce(p_link,''),
               is_shared = true, source = coalesce(nullif(source,''), 'common')
         where id = b.id
        returning * into nb;
        return json_build_object('ok', true, 'id', nb.id, 'changed_copy', false, 'is_shared', true,
          'share_mode', 'common', 'note_cleared', false);
      end if;
    end if;
  end if;

  -- (3) 다른 선생님이 공유한 책은 내 이름으로 공유·공용 반영을 할 수 없다
  if b.owner_teacher_id is not null and b.owner_teacher_id <> t.id and md in ('teacher', 'common') then
    raise exception '다른 선생님이 공유한 책은 전체 공유 목록에서 직접 고칠 수 없어요. 나만 보기로 고르면 내 화면에만 저장돼요.' using errcode='P0001';
  end if;

  -- (4) 내 화면에만 보이는 내 책으로 새로 만들고 원본은 가린다
  insert into public.books (stage, seq, title, author, publisher, pages, cover_url, link, note, genre, isbn,
                            source, owner_teacher_id, is_shared, created_by)
  values (nm, b.seq, trim(p_title), coalesce(p_author,''), coalesce(p_publisher,''), p_pages,
          coalesce(p_cover_url,''), coalesce(p_link,''), coalesce(p_note,''), coalesce(b.genre,''), b.isbn,
          'personal', t.id, (md = 'teacher'), t.id)
  returning * into nb;

  insert into public.teacher_hidden_books (teacher_id, book_id) values (t.id, b.id)
  on conflict do nothing;

  -- 내 반·내 자료·내 퀴즈는 새 책을 가리키게 옮긴다 (다른 선생님 것은 그대로)
  update public.class_books cb set book_id = nb.id
    from public.classes c
   where cb.class_id = c.id and c.teacher_id = t.id and cb.book_id = b.id;
  update public.writings w set book_id = nb.id
    from public.classes c
   where w.class_id = c.id and c.teacher_id = t.id and w.book_id = b.id;
  update public.materials set book_id = nb.id where book_id = b.id and teacher_id = t.id;
  update public.quizzes set book_id = nb.id where book_id = b.id and teacher_id = t.id;

  return json_build_object('ok', true, 'id', nb.id, 'changed_copy', true,
    'hidden_book_id', b.id, 'is_shared', nb.is_shared,
    'share_mode', case when md = 'teacher' then 'teacher' else 'private' end,
    'note_cleared', false);
end $$;

grant execute on function public.book_update(text, text, uuid, text, text, text, int, text, text, text, text, boolean, text) to anon, authenticated;

-- ---------- 6. 책 지우기: 대표 선생님은 공용 책도 지울 수 있다 ----------
drop function if exists public.book_delete(text, text, uuid);

create function public.book_delete(p_name text, p_code text, p_book_id uuid, p_mode text default null)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; b public.books; admin boolean; md text;
begin
  t := public.t_check(p_name, p_code);
  admin := coalesce(t.is_admin, false);
  select * into b from public.books where id = p_book_id;
  if b.id is null then raise exception '책을 찾을 수 없습니다.' using errcode='P0001'; end if;
  md := lower(trim(coalesce(p_mode, '')));

  -- 내 책(내 이름으로 공유한 책 포함) — 지운다. 아이들 글은 책 제목만 남기고 보관.
  if b.owner_teacher_id = t.id then
    update public.writings set book_id = null, book_title = coalesce(nullif(book_title,''), b.title) where book_id = b.id;
    update public.class_books set book_id = null where book_id = b.id;
    delete from public.books where id = b.id;
    return json_build_object('ok', true, 'deleted', true, 'hidden', false);
  end if;

  -- 공용 책 — 대표 선생님만 완전히 지울 수 있고, 기본은 내 화면에서만 가린다
  if b.owner_teacher_id is null then
    if md = 'delete' then
      if not admin then
        raise exception '공용 목록의 책은 대표 선생님(이지영)만 지울 수 있어요. 내 화면에서 빼기는 누구나 할 수 있어요.' using errcode='P0001';
      end if;
      update public.writings set book_id = null, book_title = coalesce(nullif(book_title,''), b.title) where book_id = b.id;
      update public.class_books set book_id = null where book_id = b.id;
      delete from public.books where id = b.id;
      return json_build_object('ok', true, 'deleted', true, 'hidden', false);
    end if;
    insert into public.teacher_hidden_books (teacher_id, book_id) values (t.id, b.id)
    on conflict do nothing;
    return json_build_object('ok', true, 'deleted', false, 'hidden', true);
  end if;

  -- 다른 선생님이 공유한 책 — 내 화면에서만 가린다
  if b.is_shared then
    insert into public.teacher_hidden_books (teacher_id, book_id) values (t.id, b.id)
    on conflict do nothing;
    return json_build_object('ok', true, 'deleted', false, 'hidden', true);
  end if;

  raise exception '내가 만든 개인 목록의 책만 지울 수 있어요.' using errcode='P0001';
end $$;

grant execute on function public.book_delete(text, text, uuid, text) to anon, authenticated;

-- ---------- 7. 확인 ----------
-- select name, is_admin, list_order from public.teachers;                   -- 이지영 true / null
-- select count(*) from public.books;                                        -- 233
-- select count(*) from public.books where owner_teacher_id is null;         -- 148 (공용)
-- select public.teacher_list_order_save('이지영','362020','["새싹","나무","열매","한국사"]'::jsonb);

notify pgrst, 'reload schema';

-- ============================================================
--  2026-12-10 (8) 목록 안 책 순서 바꾸기 — ⇅ 책 순서
-- ============================================================
create or replace function public.books_reorder(p_name text, p_code text, p_book_ids uuid[])
returns json language plpgsql security definer
set search_path = public as $$
declare
  t public.teachers;
  admin boolean;
  n int;
  hits int;
  stages int;
  st text;
  common_n int;
  other_n int;
begin
  t := public.t_check(p_name, p_code);
  admin := coalesce(t.is_admin, false);

  if p_book_ids is null or array_length(p_book_ids, 1) is null then
    raise exception '순서를 바꿀 책이 없어요.' using errcode = 'P0001';
  end if;

  n := array_length(p_book_ids, 1);

  select count(distinct x) into hits from unnest(p_book_ids) as x;
  if hits <> n then
    raise exception '책 목록을 다시 확인해 주세요. (같은 책이 두 번 들어 있어요)' using errcode = 'P0001';
  end if;

  select count(*), count(distinct b.stage) into hits, stages
    from public.books b
   where b.id = any(p_book_ids)
     and (b.owner_teacher_id is null or b.owner_teacher_id = t.id or b.is_shared);
  if hits <> n then
    raise exception '책을 찾을 수 없습니다.' using errcode = 'P0001';
  end if;
  if stages > 1 then
    raise exception '같은 목록의 책만 순서를 바꿀 수 있어요.' using errcode = 'P0001';
  end if;

  select b.stage into st from public.books b where b.id = p_book_ids[1];

  select count(*) filter (where b.owner_teacher_id is null),
         count(*) filter (where b.owner_teacher_id is not null and b.owner_teacher_id <> t.id)
    into common_n, other_n
    from public.books b
   where b.id = any(p_book_ids);

  if other_n > 0 then
    raise exception '다른 선생님이 올린 책이 있어 순서를 바꿀 수 없어요.' using errcode = 'P0001';
  end if;
  if common_n > 0 and not admin then
    raise exception '다른 선생님이 올린 책이나 공용 책 순서는 바꿀 수 없어요.' using errcode = 'P0001';
  end if;

  update public.books b
     set seq = u.ord
    from (select x.id, x.ord from unnest(p_book_ids) with ordinality as x(id, ord)) u
   where b.id = u.id;

  return json_build_object('ok', true, 'stage', st, 'reordered', n);
end $$;

grant execute on function public.books_reorder(text, text, uuid[]) to anon, authenticated;

-- ============================================================
-- 2026-12-11 (1) 13가지 개선 — 한국사 공용 목록·목록 공개·교사 질문·글쓰기 주제
-- ============================================================


-- ---------- 1. 한국사: 기본 공용 목록 ----------
update public.books b
   set owner_teacher_id = null,
       is_shared = false,
       source = 'common'
  from public.teachers t
 where t.name = '이지영'
   and b.owner_teacher_id = t.id
   and b.stage = '한국사';

delete from public.teacher_lists l
 using public.teachers t
 where t.id = l.teacher_id
   and t.name = '이지영'
   and l.name = '한국사';

-- 공용 책 순서(seq)를 1..n 으로 정리
with x as (
  select b.id, row_number() over (order by b.seq nulls last, b.title) as rn
    from public.books b
   where b.stage = '한국사' and b.owner_teacher_id is null
)
update public.books b
   set seq = x.rn
  from x
 where b.id = x.id;

-- ---------- 2. 우리고전 · 지정도서 외 · 시리즈 도서: 공개(오픈) 목록 ----------
update public.teacher_lists l
   set is_shared = true
  from public.teachers t
 where t.id = l.teacher_id
   and t.name = '이지영'
   and l.name in ('우리고전', '지정도서 외', '시리즈 도서', '목록외도서', '시리즈');

update public.books b
   set is_shared = true
  from public.teachers t
 where t.id = b.owner_teacher_id
   and t.name = '이지영'
   and b.stage in ('우리고전', '지정도서 외', '시리즈 도서', '목록외도서', '시리즈');

-- ---------- 3. '공통' → '교사 질문' (글은 그대로 보존) ----------
update public.writings
   set student_name = '교사 질문'
 where btrim(student_name) = '공통';

delete from public.students s
 where btrim(s.name) = '공통';

-- 학생 이름으로 '공통'·'교사 질문'을 다시 만들지 못하게 (명단 추가·학생 입장·이름 수정 모두)
create or replace function public._guard_student_name()
returns trigger language plpgsql as $$
begin
  new.name := btrim(new.name);
  if new.name in ('공통', '교사 질문') then
    raise exception '이 이름은 학생 이름으로 쓸 수 없어요.' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists students_name_guard on public.students;
create trigger students_name_guard
  before insert or update of name on public.students
  for each row execute function public._guard_student_name();

-- ---------- 4. 글쓰기 주제: 반별로 저장·수정 ----------
create or replace function public.teacher_book_topic(p_name text, p_code text,
    p_class_book_id uuid, p_topic text)
returns json language plpgsql security definer
set search_path = public as $$
declare t public.teachers; cur public.class_books;
begin
  t := public.t_check(p_name, p_code);
  select cb.* into cur
    from public.class_books cb
    join public.classes c on c.id = cb.class_id
   where cb.id = p_class_book_id and c.teacher_id = t.id;
  if cur.id is null then
    raise exception '책을 찾을 수 없습니다.' using errcode = 'P0001';
  end if;
  update public.class_books
     set writing_topic = coalesce(p_topic, '')
   where id = p_class_book_id;
  return json_build_object('ok', true, 'id', p_class_book_id,
    'writing_topic', coalesce(p_topic, ''));
end $$;

grant execute on function public.teacher_book_topic(text, text, uuid, text) to anon, authenticated;

-- ---------- 확인용 ----------
-- select stage, owner_teacher_id, is_shared, count(*) from public.books
--  where stage in ('한국사','우리고전','지정도서 외','시리즈 도서') group by 1,2,3 order by 1;
-- select name, is_shared, (select count(*) from public.books b
--          join public.teachers t2 on t2.id = l.teacher_id
--         where b.owner_teacher_id = l.teacher_id and b.stage = l.name) as books
--   from public.teacher_lists l join public.teachers t on t.id = l.teacher_id
--  where t.name = '이지영' order by seq;
-- select student_name, count(*) from public.writings where student_name in ('공통','교사 질문') group by 1;
-- select name from public.students where name = '공통';


-- ============================================================
-- 2026-12-11 (2) 반별 공지사항 (class_notices)
--   · 교사: teacher_notice_list / teacher_notice_save / teacher_notice_delete
--   · 학생: student_join 응답의 'notices' 키
-- ============================================================

create table if not exists public.class_notices (
  id         uuid primary key default gen_random_uuid(),
  class_id   uuid not null references public.classes(id) on delete cascade,
  title      text not null default '',
  body       text not null,
  pinned     boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists class_notices_class_idx
  on public.class_notices (class_id, pinned desc, created_at desc);

alter table public.class_notices enable row level security;
revoke all on public.class_notices from anon, authenticated;

create or replace function public.teacher_notice_list(p_name text, p_code text, p_class_id uuid)
returns json language plpgsql security definer
set search_path = public as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  if not exists (select 1 from public.classes c where c.id = p_class_id and c.teacher_id = t.id) then
    raise exception '반을 찾을 수 없습니다.' using errcode = 'P0001';
  end if;
  return coalesce((
    select json_agg(json_build_object(
      'id', n.id, 'title', n.title, 'body', n.body, 'pinned', n.pinned,
      'created_at', n.created_at, 'updated_at', n.updated_at
    ) order by n.pinned desc, n.created_at desc)
    from public.class_notices n
   where n.class_id = p_class_id), '[]'::json);
end $$;

grant execute on function public.teacher_notice_list(text, text, uuid) to anon, authenticated;

create or replace function public.teacher_notice_save(
  p_name text, p_code text, p_class_id uuid,
  p_notice_id uuid default null, p_title text default '', p_body text default '',
  p_pinned boolean default false)
returns json language plpgsql security definer
set search_path = public as $$
declare t public.teachers; n public.class_notices;
begin
  t := public.t_check(p_name, p_code);
  if not exists (select 1 from public.classes c where c.id = p_class_id and c.teacher_id = t.id) then
    raise exception '반을 찾을 수 없습니다.' using errcode = 'P0001';
  end if;
  if btrim(coalesce(p_body, '')) = '' then
    raise exception '공지 내용을 입력해 주세요.' using errcode = 'P0001';
  end if;
  if p_notice_id is null then
    insert into public.class_notices (class_id, title, body, pinned)
    values (p_class_id, btrim(coalesce(p_title, '')), btrim(p_body), coalesce(p_pinned, false))
    returning * into n;
  else
    update public.class_notices
       set title = btrim(coalesce(p_title, '')),
           body = btrim(p_body),
           pinned = coalesce(p_pinned, false),
           updated_at = now()
     where id = p_notice_id and class_id = p_class_id
     returning * into n;
    if n.id is null then
      raise exception '공지를 찾을 수 없습니다.' using errcode = 'P0001';
    end if;
  end if;
  return json_build_object(
    'id', n.id, 'title', n.title, 'body', n.body, 'pinned', n.pinned,
    'created_at', n.created_at, 'updated_at', n.updated_at);
end $$;

grant execute on function public.teacher_notice_save(text, text, uuid, uuid, text, text, boolean)
  to anon, authenticated;

create or replace function public.teacher_notice_delete(p_name text, p_code text, p_notice_id uuid)
returns json language plpgsql security definer
set search_path = public as $$
declare t public.teachers; gone uuid;
begin
  t := public.t_check(p_name, p_code);
  delete from public.class_notices n
   using public.classes c
   where n.id = p_notice_id
     and c.id = n.class_id
     and c.teacher_id = t.id
  returning n.id into gone;
  if gone is null then
    raise exception '공지를 찾을 수 없습니다.' using errcode = 'P0001';
  end if;
  return json_build_object('ok', true, 'id', gone);
end $$;

grant execute on function public.teacher_notice_delete(text, text, uuid) to anon, authenticated;

-- student_join: 'notices' 키 추가 (기존 키 그대로) — 위 2946줄 정의를 대체합니다.
create or replace function public.student_join(p_code text, p_name text)
returns json language plpgsql security definer
set search_path = public as $$
declare c public.classes; t public.teachers;
begin
  c := public._class_by_code(p_code);
  if length(trim(coalesce(p_name,''))) < 1 then
    raise exception '이름을 입력해 주세요.' using errcode='P0001';
  end if;
  insert into public.students (class_id, name) values (c.id, trim(p_name))
  on conflict (class_id, name) do nothing;
  select * into t from public.teachers where id = c.teacher_id;
  return json_build_object(
    'class_id', c.id, 'class_name', c.name, 'description', c.description,
    'schedule', c.schedule, 'teacher_name', t.name,
    'started_on', (select s.started_on from public.students s
                    where s.class_id = c.id
                      and lower(trim(s.name)) = lower(trim(p_name)) limit 1),
    'writing_count', (select count(*) from public.writings w where w.class_id = c.id),
    'students', coalesce((select json_agg(s.name order by s.name) from public.students s where s.class_id = c.id), '[]'::json),
    'notices', coalesce((select json_agg(json_build_object(
                    'id', n.id, 'title', n.title, 'body', n.body, 'pinned', n.pinned,
                    'created_at', n.created_at, 'updated_at', n.updated_at)
                  order by n.pinned desc, n.created_at desc)
                 from public.class_notices n
                where n.class_id = c.id), '[]'::json)
  );
end $$;

grant execute on function public.student_join(text, text) to anon, authenticated;

-- ============================================================
--  인문고전 북클럽 · 2026-12-14
--  🌿 고여세 학생 이력 · 시즌별 도서 · 질문 아카이브
--  (migration-2026-12-14-goyeose-history.sql 과 같은 내용입니다)
-- ============================================================


-- ---------- 1. 반에 시즌명 ----------
alter table public.classes add column if not exists goyeose_season text;
create index if not exists classes_goyeose_season_idx on public.classes (goyeose_season)
  where coalesce(is_goyeose, false);

-- ---------- 2. 표 ----------
create table if not exists public.goyeose_seasons (
  season     text primary key,              -- '시즌1' … '시즌9'
  seq        int  not null default 0,
  term       text,                          -- '2023 상반기'
  status     text,                          -- 종료 / 진행중 / 준비
  note       text,
  updated_at timestamptz not null default now()
);

create table if not exists public.goyeose_students (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  person_key    text not null unique,        -- md5(이름|연락처숫자) — 연락처 원문 없음
  grade         text,                        -- 가장 최근 학년
  region        text,                        -- 가장 최근 거주지역(시 단위)
  phone_tail    text,                        -- 학부모 연락처 뒷 4자리 (동명이인 구분용)
  first_season  text,
  last_season   text,
  season_count  int not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists goyeose_students_name_idx on public.goyeose_students (name);

create table if not exists public.goyeose_enrollments (
  id             uuid primary key default gen_random_uuid(),
  student_id     uuid not null references public.goyeose_students(id) on delete cascade,
  season         text not null,
  class_name     text not null,
  stage          text,                       -- 새싹 / 나무 / 열매 / 우리고전 / 한국사 / 세계사
  teacher_name   text,
  grade          text,
  attend_total   int not null default 0,
  attend_present int not null default 0,
  attend_absent  int not null default 0,
  attend_note    int not null default 0,     -- 해당없음·확인필요
  first_session  date,
  last_session   date,
  note           text,
  unique (student_id, season, class_name)
);
create index if not exists goyeose_enrollments_season_idx on public.goyeose_enrollments (season);

create table if not exists public.goyeose_books (
  id         uuid primary key default gen_random_uuid(),
  stage      text not null,
  class_name text,                           -- null 이면 단계 공통
  seq        int,
  title      text not null,
  author     text,
  publisher  text,
  link       text,
  note       text,
  cover_url  text,
  source     text not null default 'class',  -- class(반별) / stage(단계 공통)
  updated_at timestamptz not null default now()
);
create unique index if not exists goyeose_books_key
  on public.goyeose_books (stage, coalesce(class_name, ''), coalesce(seq, 0), title);

-- 시즌별 질문 아카이브 — 카페에서 옮겨 온 질문과 리딩존 <연구질문>
create table if not exists public.goyeose_questions (
  id           uuid primary key default gen_random_uuid(),
  season       text,
  class_name   text,
  author_name  text,                          -- 질문을 남긴 학생(또는 선생님) 이름
  book_title   text,
  content      text not null,
  kind         text not null default '질문',  -- 질문 / 연구질문 / 점검
  is_research  boolean not null default false,
  session_date date,
  source       text not null default 'cafe',  -- cafe / app / manual
  created_by   uuid references public.teachers(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists goyeose_questions_season_idx on public.goyeose_questions (season);

create table if not exists public.goyeose_meta (
  key        text primary key,
  value      text,
  updated_at timestamptz not null default now()
);

alter table public.goyeose_seasons     enable row level security;
alter table public.goyeose_students    enable row level security;
alter table public.goyeose_enrollments enable row level security;
alter table public.goyeose_books       enable row level security;
alter table public.goyeose_questions   enable row level security;
alter table public.goyeose_meta        enable row level security;
revoke all on public.goyeose_seasons, public.goyeose_students, public.goyeose_enrollments,
              public.goyeose_books, public.goyeose_questions, public.goyeose_meta
  from anon, authenticated;

-- ---------- 3. 고여세 화면을 볼 수 있는 선생님인지 ----------
--  함수 안에서 매번 같은 조건을 씁니다: 대표 선생님 · 고여세 테이블리더 ·
--  고여세 그룹 반을 가진 선생님.
create or replace function public._goyeose_can(t public.teachers)
returns boolean language sql security definer
set search_path = public, extensions as $$
  select coalesce(t.is_admin, false) or coalesce(t.is_goyeose, false)
      or exists (select 1 from public.classes c
                  where c.teacher_id = t.id and coalesce(c.is_goyeose, false));
$$;
revoke all on function public._goyeose_can(public.teachers) from public, anon, authenticated;

-- ---------- 4. 시즌 목록 · 동기화 상태 ----------
create or replace function public.goyeose_seasons_list(p_name text, p_code text)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  if not public._goyeose_can(t) then
    raise exception '고여세 그룹 선생님만 볼 수 있어요.' using errcode = 'P0001';
  end if;
  return coalesce((
    select json_agg(json_build_object('season', s.season, 'seq', s.seq, 'term', s.term,
                                      'status', s.status, 'note', s.note)
                    order by s.seq, s.season)
      from public.goyeose_seasons s), '[]'::json);
end $$;

create or replace function public.goyeose_status(p_name text, p_code text)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  if not public._goyeose_can(t) then
    raise exception '고여세 그룹 선생님만 볼 수 있어요.' using errcode = 'P0001';
  end if;
  return json_build_object(
    'last_sync',   (select value from public.goyeose_meta where key = 'last_sync'),
    'source_sheet',(select value from public.goyeose_meta where key = 'source_sheet'),
    'students',    (select count(*) from public.goyeose_students),
    'enrollments', (select count(*) from public.goyeose_enrollments),
    'books',       (select count(*) from public.goyeose_books),
    'questions',   (select count(*) from public.goyeose_questions),
    'seasons',     coalesce((select json_agg(json_build_object('season', s.season, 'seq', s.seq, 'term', s.term, 'status', s.status)
                                              order by s.seq, s.season)
                               from public.goyeose_seasons s), '[]'::json));
end $$;

-- ---------- 5. 학생 목록 (시즌 필터 · 이름 찾기) ----------
create or replace function public.goyeose_history_list(
  p_name text, p_code text, p_season text default null, p_q text default null)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; q text; sea text;
begin
  t := public.t_check(p_name, p_code);
  if not public._goyeose_can(t) then
    raise exception '고여세 그룹 선생님만 볼 수 있어요.' using errcode = 'P0001';
  end if;
  q   := nullif(btrim(coalesce(p_q, '')), '');
  sea := nullif(btrim(coalesce(p_season, '')), '');
  if sea = '전체' then sea := null; end if;

  return coalesce((
    select json_agg(x order by x.name, x.grade)
      from (
        select s.id, s.name, coalesce(s.grade, '') as grade, coalesce(s.region, '') as region,
               coalesce(s.phone_tail, '') as phone_tail,
               s.first_season, s.last_season, s.season_count,
               (select count(*) from public.goyeose_questions qq
                 where qq.author_name = s.name) as question_count,
               coalesce((
                 select json_agg(json_build_object(
                          'season', e.season,
                          'season_seq', coalesce(ss.seq, 0),
                          'class_name', e.class_name,
                          'stage', e.stage,
                          'teacher_name', e.teacher_name,
                          'grade', e.grade,
                          'present', e.attend_present,
                          'total', e.attend_total,
                          'absent', e.attend_absent,
                          'last_session', e.last_session)
                        order by coalesce(ss.seq, 0), e.season)
                   from public.goyeose_enrollments e
                   left join public.goyeose_seasons ss on ss.season = e.season
                  where e.student_id = s.id), '[]'::json) as seasons
          from public.goyeose_students s
         where (q is null or s.name ilike '%' || q || '%')
           and (sea is null or exists (select 1 from public.goyeose_enrollments e2
                                        where e2.student_id = s.id and e2.season = sea))
      ) x), '[]'::json);
end $$;

-- 이름으로 학생 찾기 (명단에서 이름을 눌렀을 때 · 동명이인이면 여럿)
create or replace function public.goyeose_student_find(p_name text, p_code text, p_student text)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; nm text; n_exact int;
begin
  t := public.t_check(p_name, p_code);
  if not public._goyeose_can(t) then
    raise exception '고여세 그룹 선생님만 볼 수 있어요.' using errcode = 'P0001';
  end if;
  nm := btrim(coalesce(p_student, ''));
  if nm = '' then return '[]'::json; end if;

  select count(*) into n_exact from public.goyeose_students where btrim(name) = nm;

  -- 이름이 똑같은 학생이 있으면 그 학생만, 없으면 성을 뺀 이름으로 찾습니다
  -- ('윤우' → '정윤우'). 여러 명이면 화면에서 골라요.
  return coalesce((
    select json_agg(json_build_object(
             'id', s.id, 'name', s.name, 'grade', coalesce(s.grade, ''),
             'region', coalesce(s.region, ''), 'phone_tail', coalesce(s.phone_tail, ''),
             'season_count', s.season_count,
             'first_season', s.first_season, 'last_season', s.last_season,
             'classes', coalesce((select string_agg(e.class_name, ', ' order by e.season)
                                    from public.goyeose_enrollments e
                                   where e.student_id = s.id and e.season = s.last_season), ''),
             'exact', (btrim(s.name) = nm))
           order by (btrim(s.name) = nm) desc, s.name, s.grade)
      from public.goyeose_students s
     where btrim(s.name) = nm
        or (n_exact = 0 and s.name like '%' || nm and length(s.name) > length(nm))
     limit 40), '[]'::json);
end $$;

-- ---------- 6. 학생 한 명 — 시즌 이력 · 읽은 책 · 질문 ----------
create or replace function public.goyeose_student_detail(p_name text, p_code text, p_student_id uuid)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; s public.goyeose_students; enrollments json; questions json;
begin
  t := public.t_check(p_name, p_code);
  if not public._goyeose_can(t) then
    raise exception '고여세 그룹 선생님만 볼 수 있어요.' using errcode = 'P0001';
  end if;
  select * into s from public.goyeose_students where id = p_student_id;
  if s.id is null then
    raise exception '고여세 학생을 찾을 수 없습니다.' using errcode = 'P0001';
  end if;

  -- 시즌마다: 그 반의 선정도서 → (꼬리 뗀) 같은 반 이름 → 단계 공통 순으로 찾습니다.
  select coalesce(json_agg(json_build_object(
           'season', e.season,
           'season_seq', coalesce(ss.seq, 0),
           'term', ss.term,
           'class_name', e.class_name,
           'stage', e.stage,
           'teacher_name', e.teacher_name,
           'grade', e.grade,
           'present', e.attend_present,
           'absent', e.attend_absent,
           'total', e.attend_total,
           'note_count', e.attend_note,
           'first_session', e.first_session,
           'last_session', e.last_session,
           'note', e.note,
           'books', bk.books,
           'books_source', bk.src
         ) order by coalesce(ss.seq, 0), e.season))
     into enrollments
     from public.goyeose_enrollments e
     left join public.goyeose_seasons ss on ss.season = e.season
     cross join lateral (
       select coalesce(
                (select json_agg(json_build_object('title', b.title, 'author', b.author,
                           'publisher', b.publisher, 'link', b.link, 'seq', b.seq,
                           'cover_url', b.cover_url)
                         order by b.seq nulls last, b.title)
                   from public.goyeose_books b
                  where b.class_name = e.class_name),
                (select json_agg(json_build_object('title', b.title, 'author', b.author,
                           'publisher', b.publisher, 'link', b.link, 'seq', b.seq,
                           'cover_url', b.cover_url)
                         order by b.seq nulls last, b.title)
                   from public.goyeose_books b
                  where b.class_name = regexp_replace(regexp_replace(e.class_name, '[-_][^-_]*$', ''), '\\s+$', '')),
                (select json_agg(json_build_object('title', b.title, 'author', b.author,
                           'publisher', b.publisher, 'link', b.link, 'seq', b.seq,
                           'cover_url', b.cover_url)
                         order by b.seq nulls last, b.title)
                   from public.goyeose_books b
                  where b.class_name is null and b.stage = e.stage),
                '[]'::json) as books,
              case
                when exists (select 1 from public.goyeose_books b where b.class_name = e.class_name)
                  or exists (select 1 from public.goyeose_books b
                              where b.class_name = regexp_replace(regexp_replace(e.class_name, '[-_][^-_]*$', ''), '\\s+$', ''))
                  then 'class'
                when exists (select 1 from public.goyeose_books b
                              where b.class_name is null and b.stage = e.stage) then 'stage'
                else 'none' end as src
     ) bk
    where e.student_id = s.id;

  -- 질문: 카페·아카이브 + 앱의 고여세 반에 남긴 질문
  select coalesce(json_agg(x order by x.season_seq desc nulls last, x.session_date desc nulls last, x.created_at desc), '[]'::json)
    into questions
    from (
      select q.id::text as id, q.season, coalesce(ss.seq, 0) as season_seq,
             coalesce(q.book_title, '') as book_title, q.content, q.is_research,
             coalesce(q.kind, '질문') as kind, q.session_date, q.created_at,
             coalesce(q.class_name, '') as class_name, coalesce(nullif(q.source, ''), 'cafe') as source
        from public.goyeose_questions q
        left join public.goyeose_seasons ss on ss.season = q.season
       where btrim(coalesce(q.author_name, '')) = btrim(s.name)
      union all
      select w.id::text, c.goyeose_season, coalesce(ss.seq, 0),
             coalesce(nullif(w.book_title, ''), b.title, ''), w.content,
             (w.content ilike '%<연구질문>%'),
             case when w.student_name in ('교사 질문', '공통') then '교사 질문' else '질문' end,
             w.session_date, w.created_at, c.name, 'app'
        from public.writings w
        join public.classes c on c.id = w.class_id
        left join public.books b on b.id = w.book_id
        left join public.goyeose_seasons ss on ss.season = c.goyeose_season
       where coalesce(c.is_goyeose, false)
         and w.kind = '질문'
         and btrim(w.student_name) = btrim(s.name)
    ) x;

  return json_build_object(
    'student', json_build_object('id', s.id, 'name', s.name, 'grade', s.grade,
                'region', s.region, 'phone_tail', s.phone_tail,
                'first_season', s.first_season,
                'last_season', s.last_season, 'season_count', s.season_count),
    'enrollments', coalesce(enrollments, '[]'::json),
    'questions', questions);
end $$;

-- ---------- 7. 시즌별 질문 모아 보기 (앱 질문 + 카페 아카이브) ----------
create or replace function public.goyeose_question_board(
  p_name text, p_code text, p_season text default null,
  p_research_only boolean default false, p_q text default null)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; q text; sea text;
begin
  t := public.t_check(p_name, p_code);
  if not public._goyeose_can(t) then
    raise exception '고여세 그룹 선생님만 볼 수 있어요.' using errcode = 'P0001';
  end if;
  q := nullif(btrim(coalesce(p_q, '')), '');
  sea := nullif(btrim(coalesce(p_season, '')), '');
  if sea = '전체' then sea := null; end if;

  return json_build_object(
    'items', coalesce((
      select json_agg(x order by x.season_seq desc nulls last, x.session_date desc nulls last, x.created_at desc)
        from (
          select q.id::text as id, q.season, coalesce(ss.seq, 0) as season_seq,
                 coalesce(q.book_title, '') as book_title, q.content, q.is_research,
                 coalesce(q.kind, '질문') as kind, q.session_date, q.created_at,
                 coalesce(q.class_name, '') as class_name, '' as teacher_name,
                 coalesce(q.author_name, '') as author_name, null::uuid as class_id,
                 coalesce(nullif(q.source, ''), 'cafe') as source
            from public.goyeose_questions q
            left join public.goyeose_seasons ss on ss.season = q.season
           where (sea is null or q.season = sea)
          union all
          select w.id::text, c.goyeose_season, coalesce(ss.seq, 0),
                 coalesce(nullif(w.book_title, ''), b.title, ''), w.content,
                 (w.content ilike '%<연구질문>%'),
                 case when w.student_name in ('교사 질문', '공통') then '교사 질문' else '학생 질문' end,
                 w.session_date, w.created_at, c.name, tt.name, w.student_name, w.class_id, 'app'
            from public.writings w
            join public.classes c on c.id = w.class_id
            join public.teachers tt on tt.id = c.teacher_id
            left join public.books b on b.id = w.book_id
            left join public.goyeose_seasons ss on ss.season = c.goyeose_season
           where coalesce(c.is_goyeose, false)
             and w.kind = '질문'
             and (sea is null or c.goyeose_season = sea)
        ) x
       where (not coalesce(p_research_only, false) or x.is_research)
         and (q is null
              or x.content ilike '%' || q || '%'
              or x.book_title ilike '%' || q || '%'
              or x.author_name ilike '%' || q || '%')), '[]'::json),
    'seasons', coalesce((
      select json_agg(json_build_object('season', s.season, 'seq', s.seq, 'term', s.term, 'status', s.status)
                      order by s.seq, s.season)
        from public.goyeose_seasons s), '[]'::json),
    'status', json_build_object(
      'last_sync', (select value from public.goyeose_meta where key = 'last_sync'),
      'students',  (select count(*) from public.goyeose_students)));
end $$;

-- ---------- 8. 질문 넣기 (카페에서 옮길 때) ----------
create or replace function public.goyeose_question_add(
  p_name text, p_code text, p_season text, p_author text, p_book text,
  p_content text, p_research boolean default null, p_session_date date default null,
  p_class_name text default null)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; q public.goyeose_questions; rs boolean;
begin
  t := public.t_check(p_name, p_code);
  if not public._goyeose_can(t) then
    raise exception '고여세 그룹 선생님만 질문을 넣을 수 있어요.' using errcode = 'P0001';
  end if;
  if btrim(coalesce(p_content, '')) = '' then
    raise exception '질문 내용을 넣어 주세요.' using errcode = 'P0001';
  end if;
  rs := coalesce(p_research, p_content ilike '%<연구질문>%');
  insert into public.goyeose_questions
    (season, class_name, author_name, book_title, content, kind, is_research, session_date, source, created_by)
  values
    (nullif(btrim(coalesce(p_season, '')), ''), nullif(btrim(coalesce(p_class_name, '')), ''),
     nullif(btrim(coalesce(p_author, '')), ''), nullif(btrim(coalesce(p_book, '')), ''),
     btrim(p_content), case when rs then '연구질문' else '질문' end, rs, p_session_date, 'manual', t.id)
  returning * into q;
  return json_build_object('id', q.id, 'is_research', q.is_research);
end $$;

-- 여러 개 한 번에 (카페 글 붙여넣기 → 시즌·이름·질문)
create or replace function public.goyeose_question_bulk_add(
  p_name text, p_code text, p_items jsonb)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; n int := 0; x jsonb; rs boolean;
begin
  t := public.t_check(p_name, p_code);
  if not public._goyeose_can(t) then
    raise exception '고여세 그룹 선생님만 질문을 넣을 수 있어요.' using errcode = 'P0001';
  end if;
  for x in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    if btrim(coalesce(x->>'content', '')) = '' then continue; end if;
    rs := coalesce((x->>'research')::boolean, (x->>'content') ilike '%<연구질문>%');
    insert into public.goyeose_questions
      (season, class_name, author_name, book_title, content, kind, is_research, session_date, source, created_by)
    values
      (nullif(btrim(coalesce(x->>'season', '')), ''), nullif(btrim(coalesce(x->>'class_name', '')), ''),
       nullif(btrim(coalesce(x->>'author', '')), ''), nullif(btrim(coalesce(x->>'book', '')), ''),
       btrim(x->>'content'), case when rs then '연구질문' else '질문' end, rs,
       nullif(x->>'session_date', '')::date, coalesce(nullif(x->>'source', ''), 'cafe'), t.id);
    n := n + 1;
  end loop;
  return json_build_object('added', n);
end $$;

-- 아카이브 질문도 내 고여세 반에 담기 (교사 질문으로)
create or replace function public.goyeose_question_to_class(
  p_name text, p_code text, p_question_id text, p_class_id uuid)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; c public.classes; q public.goyeose_questions; made public.writings; keep_id uuid;
begin
  t := public.t_check(p_name, p_code);
  select * into c from public.classes where id = p_class_id and teacher_id = t.id;
  if c.id is null then
    raise exception '반을 찾을 수 없습니다.' using errcode = 'P0001';
  end if;
  if not coalesce(c.is_goyeose, false) then
    raise exception '고여세 그룹 반에만 담을 수 있어요.' using errcode = 'P0001';
  end if;
  select * into q from public.goyeose_questions where id = p_question_id::uuid;
  if q.id is null then
    raise exception '질문을 찾을 수 없습니다.' using errcode = 'P0001';
  end if;
  select w.id into keep_id from public.writings w
   where w.class_id = p_class_id and w.student_name = '교사 질문' and w.kind = '질문'
     and btrim(w.content) = btrim(q.content)
   limit 1;
  if keep_id is not null then
    return json_build_object('copied', false, 'id', keep_id, 'reason', '이미 이 반에 담겨 있어요');
  end if;
  insert into public.writings (class_id, book_id, book_title, student_name, kind, round, page, content, session_date, source)
  values (p_class_id, null, coalesce(q.book_title, ''), '교사 질문', '질문', '', '', q.content, q.session_date, 'goyeose')
  returning * into made;
  return json_build_object('copied', true, 'id', made.id, 'class_name', c.name);
end $$;

-- ---------- 9. 반에 시즌명 붙이기 ----------
create or replace function public.goyeose_class_set_season(
  p_name text, p_code text, p_class_id uuid, p_season text)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; c public.classes;
begin
  t := public.t_check(p_name, p_code);
  if not public._goyeose_can(t) then
    raise exception '고여세 그룹 선생님만 바꿀 수 있어요.' using errcode = 'P0001';
  end if;
  update public.classes
     set goyeose_season = nullif(btrim(coalesce(p_season, '')), '')
   where id = p_class_id and teacher_id = t.id
  returning * into c;
  if c.id is null then
    raise exception '반을 찾을 수 없습니다.' using errcode = 'P0001';
  end if;
  return json_build_object('id', c.id, 'goyeose_season', c.goyeose_season);
end $$;

-- ---------- 10. 통합관리 시트 → DB 동기화 ----------
--  p_payload = { seasons:[...], books:[...], students:[{key,name,...,enrollments:[...]}] }
--  고여세 시즌·학생·분반·도서는 통째로 새로 넣습니다(시트가 기준).
--  질문 아카이브(goyeose_questions)는 지우지 않습니다.
create or replace function public.goyeose_import(p_name text, p_code text, p_payload jsonb)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers;
        n_students int := 0; n_enr int := 0; n_books int := 0; n_seasons int := 0; synced text;
begin
  t := public.t_check(p_name, p_code);
  if not coalesce(t.is_admin, false) then
    raise exception '대표 선생님만 시트를 동기화할 수 있어요.' using errcode = 'P0001';
  end if;

  insert into public.goyeose_seasons (season, seq, term, status, note, updated_at)
  select x->>'season', coalesce((x->>'seq')::int, 0), x->>'term', x->>'status', x->>'note', now()
    from jsonb_array_elements(coalesce(p_payload->'seasons', '[]'::jsonb)) x
   where coalesce(x->>'season', '') <> ''
  on conflict (season) do update
     set seq = excluded.seq, term = excluded.term, status = excluded.status,
         note = excluded.note, updated_at = now();
  get diagnostics n_seasons = row_count;

  delete from public.goyeose_books where true;
  insert into public.goyeose_books (stage, class_name, seq, title, author, publisher, link, note, cover_url, source, updated_at)
  select nullif(btrim(coalesce(x->>'stage', '')), '') , nullif(btrim(coalesce(x->>'class_name', '')), ''),
         nullif(x->>'seq', '')::int, btrim(x->>'title'), nullif(x->>'author', ''),
         nullif(x->>'publisher', ''), nullif(x->>'link', ''), nullif(x->>'note', ''),
         -- 표지: 제목에서 띄어쓰기·괄호·기호를 뺀 열쇠로 맞춥니다('코스모스 (특별판)' → '코스모스').
         (select b.cover_url from public.books b
           where b.cover_url is not null
             and regexp_replace(regexp_replace(lower(b.title), '\([^)]*\)', '', 'g'), '[^0-9a-z가-힣]', '', 'g')
                 = regexp_replace(regexp_replace(lower(x->>'title'), '\([^)]*\)', '', 'g'), '[^0-9a-z가-힣]', '', 'g')
           order by b.stage = coalesce(x->>'stage', '') desc limit 1),
         coalesce(nullif(x->>'source', ''), 'class'), now()
    from jsonb_array_elements(coalesce(p_payload->'books', '[]'::jsonb)) x
   where coalesce(btrim(x->>'title'), '') <> ''
     and coalesce(btrim(x->>'stage'), '') <> '';
  get diagnostics n_books = row_count;

  delete from public.goyeose_enrollments where true;

  -- 학생은 person_key 기준으로 넣거나 고칩니다 — 다시 맞춰도 학생 id 가 그대로라
  -- 화면 링크·질문 연결이 끊기지 않습니다.
  insert into public.goyeose_students (name, person_key, grade, region, phone_tail, first_season, last_season, season_count)
  select btrim(x->>'name'), x->>'key', nullif(x->>'grade', ''), nullif(x->>'region', ''),
         nullif(x->>'phone_tail', ''),
         nullif(x->>'first_season', ''), nullif(x->>'last_season', ''),
         coalesce((x->>'season_count')::int, jsonb_array_length(coalesce(x->'enrollments', '[]'::jsonb)))
    from jsonb_array_elements(coalesce(p_payload->'students', '[]'::jsonb)) x
   where coalesce(btrim(x->>'name'), '') <> '' and coalesce(x->>'key', '') <> ''
  on conflict (person_key) do update
     set name = excluded.name, grade = excluded.grade, region = excluded.region,
         phone_tail = excluded.phone_tail, first_season = excluded.first_season,
         last_season = excluded.last_season, season_count = excluded.season_count,
         updated_at = now();

  -- 시트에서 빠진 학생은 정리합니다(그 학생의 분반·출석 요약도 함께).
  delete from public.goyeose_students s
   where not exists (
     select 1 from jsonb_array_elements(coalesce(p_payload->'students', '[]'::jsonb)) x
      where x->>'key' = s.person_key);

  select count(*) into n_students from public.goyeose_students;

  insert into public.goyeose_enrollments
    (student_id, season, class_name, stage, teacher_name, grade,
     attend_total, attend_present, attend_absent, attend_note,
     first_session, last_session, note)
  select s.id, e->>'season', e->>'class_name', nullif(e->>'stage', ''), nullif(e->>'teacher_name', ''),
         nullif(e->>'grade', ''), coalesce((e->>'attend_total')::int, 0),
         coalesce((e->>'attend_present')::int, 0), coalesce((e->>'attend_absent')::int, 0),
         coalesce((e->>'attend_note')::int, 0),
         nullif(e->>'first_session', '')::date, nullif(e->>'last_session', '')::date, nullif(e->>'note', '')
    from jsonb_array_elements(coalesce(p_payload->'students', '[]'::jsonb)) x
    join public.goyeose_students s on s.person_key = x->>'key'
    cross join lateral jsonb_array_elements(coalesce(x->'enrollments', '[]'::jsonb)) e
   where coalesce(e->>'season', '') <> '' and coalesce(e->>'class_name', '') <> ''
  on conflict (student_id, season, class_name) do nothing;
  get diagnostics n_enr = row_count;

  synced := to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI');
  insert into public.goyeose_meta (key, value, updated_at) values ('last_sync', synced, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  insert into public.goyeose_meta (key, value, updated_at)
  values ('source_sheet', coalesce(p_payload->>'sheet_id', ''), now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  insert into public.goyeose_meta (key, value, updated_at)
  values ('sync_counts', json_build_object('students', n_students, 'enrollments', n_enr,
                                           'books', n_books, 'seasons', n_seasons)::text, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();

  return json_build_object('students', n_students, 'enrollments', n_enr,
                           'books', n_books, 'seasons', n_seasons, 'last_sync', synced);
end $$;


-- ---------- 12. 반 목록에 고여세 시즌 함께 ----------
create or replace function public.class_list(p_name text, p_code text)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  return coalesce((
    select json_agg(x order by x.created_at)
    from (
      select c.id, c.name, c.join_code, coalesce(c.description,'') as description,
             coalesce(c.schedule,'') as schedule, c.created_at,
             coalesce(c.is_goyeose, false) as is_goyeose,
             coalesce(c.goyeose_season, '') as goyeose_season,
             coalesce(to_json(c.visible_stages), '[]'::json) as visible_stages,
             (select count(*) from public.students s where s.class_id = c.id) as student_count,
             (select count(*) from public.writings w where w.class_id = c.id) as writing_count,
             (select count(*) from public.quiz_sessions q where q.class_id = c.id) as quiz_count
        from public.classes c
       where c.teacher_id = t.id
    ) x), '[]'::json);
end $$;

-- ---------- 11. 권한 ----------
grant execute on function public.goyeose_seasons_list(text, text) to anon, authenticated;
grant execute on function public.goyeose_status(text, text) to anon, authenticated;
grant execute on function public.goyeose_history_list(text, text, text, text) to anon, authenticated;
grant execute on function public.goyeose_student_find(text, text, text) to anon, authenticated;
grant execute on function public.goyeose_student_detail(text, text, uuid) to anon, authenticated;
grant execute on function public.goyeose_question_board(text, text, text, boolean, text) to anon, authenticated;
grant execute on function public.goyeose_question_add(text, text, text, text, text, text, boolean, date, text) to anon, authenticated;
grant execute on function public.goyeose_question_bulk_add(text, text, jsonb) to anon, authenticated;
grant execute on function public.goyeose_question_to_class(text, text, text, uuid) to anon, authenticated;
grant execute on function public.goyeose_class_set_season(text, text, uuid, text) to anon, authenticated;
grant execute on function public.goyeose_import(text, text, jsonb) to anon, authenticated;




-- ============================================================
--  인문고전 북클럽 · 2026-12-15
--  📝 반별 교사 수업일지 (class_journals)
--   · 담당 선생님만 쓰고 보고 고칠 수 있습니다 (학생 화면에는 없음)
--   · 교사: teacher_journal_list / teacher_journal_save / teacher_journal_delete
--   · 학생용 RPC에는 어떤 것도 넣지 않습니다.
-- ============================================================

create table if not exists public.class_journals (
  id          uuid primary key default gen_random_uuid(),
  class_id    uuid not null references public.classes(id) on delete cascade,
  teacher_id  uuid references public.teachers(id) on delete set null,
  lesson_date date not null default current_date,
  book_id     uuid references public.books(id) on delete set null,
  book_title  text not null default '',
  title       text not null default '',
  content     text not null default '',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists class_journals_class_idx
  on public.class_journals (class_id, lesson_date desc, created_at desc);

alter table public.class_journals enable row level security;
revoke all on public.class_journals from anon, authenticated;

-- ---------- 목록 (최신 수업날짜 먼저) ----------
create or replace function public.teacher_journal_list(p_name text, p_code text, p_class_id uuid)
returns json language plpgsql security definer
set search_path = public as $$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  if not exists (select 1 from public.classes c where c.id = p_class_id and c.teacher_id = t.id) then
    raise exception '반을 찾을 수 없습니다.' using errcode = 'P0001';
  end if;
  return coalesce((
    select json_agg(json_build_object(
      'id', j.id, 'lesson_date', j.lesson_date, 'book_id', j.book_id,
      'book_title', coalesce(nullif(j.book_title, ''), b.title, ''),
      'title', j.title, 'content', j.content,
      'created_at', j.created_at, 'updated_at', j.updated_at
    ) order by j.lesson_date desc, j.created_at desc)
    from public.class_journals j
    left join public.books b on b.id = j.book_id
   where j.class_id = p_class_id), '[]'::json);
end $$;

grant execute on function public.teacher_journal_list(text, text, uuid) to anon, authenticated;

-- ---------- 저장 / 수정 ----------
create or replace function public.teacher_journal_save(
  p_name text, p_code text, p_class_id uuid,
  p_journal_id uuid default null, p_lesson_date date default null,
  p_book_id uuid default null, p_book_title text default '',
  p_title text default '', p_content text default '')
returns json language plpgsql security definer
set search_path = public as $$
declare t public.teachers; j public.class_journals;
  btitle text; d date;
begin
  t := public.t_check(p_name, p_code);
  if not exists (select 1 from public.classes c where c.id = p_class_id and c.teacher_id = t.id) then
    raise exception '반을 찾을 수 없습니다.' using errcode = 'P0001';
  end if;
  if btrim(coalesce(p_title, '')) = '' and btrim(coalesce(p_content, '')) = '' then
    raise exception '수업일지 내용을 적어 주세요.' using errcode = 'P0001';
  end if;

  d := coalesce(p_lesson_date, current_date);

  btitle := btrim(coalesce(p_book_title, ''));
  if p_book_id is not null then
    select b.title into btitle from public.books b where b.id = p_book_id;
    if btitle is null then
      raise exception '책을 찾을 수 없습니다.' using errcode = 'P0001';
    end if;
  end if;

  if p_journal_id is null then
    insert into public.class_journals
      (class_id, teacher_id, lesson_date, book_id, book_title, title, content)
    values (p_class_id, t.id, d, p_book_id, btitle,
            btrim(coalesce(p_title, '')), btrim(coalesce(p_content, '')))
    returning * into j;
  else
    update public.class_journals
       set lesson_date = d,
           book_id = p_book_id,
           book_title = btitle,
           title = btrim(coalesce(p_title, '')),
           content = btrim(coalesce(p_content, '')),
           updated_at = now()
     where id = p_journal_id and class_id = p_class_id
     returning * into j;
    if j.id is null then
      raise exception '수업일지를 찾을 수 없습니다.' using errcode = 'P0001';
    end if;
  end if;

  return json_build_object(
    'id', j.id, 'lesson_date', j.lesson_date, 'book_id', j.book_id,
    'book_title', j.book_title, 'title', j.title, 'content', j.content,
    'created_at', j.created_at, 'updated_at', j.updated_at);
end $$;

grant execute on function public.teacher_journal_save(
  text, text, uuid, uuid, date, uuid, text, text, text) to anon, authenticated;

-- ---------- 삭제 ----------
create or replace function public.teacher_journal_delete(p_name text, p_code text, p_journal_id uuid)
returns json language plpgsql security definer
set search_path = public as $$
declare t public.teachers; gone uuid;
begin
  t := public.t_check(p_name, p_code);
  delete from public.class_journals j
   using public.classes c
   where j.id = p_journal_id
     and c.id = j.class_id
     and c.teacher_id = t.id
  returning j.id into gone;
  if gone is null then
    raise exception '수업일지를 찾을 수 없습니다.' using errcode = 'P0001';
  end if;
  return json_build_object('ok', true, 'id', gone);
end $$;

grant execute on function public.teacher_journal_delete(text, text, uuid) to anon, authenticated;

-- ---------- 확인용 ----------
-- select c.name, count(j.id) from public.classes c
--   left join public.class_journals j on j.class_id = c.id group by 1 order by 1;


-- ============================================================
-- 2026-12-16 적용분 (migration-2026-12-16-fixes.sql 과 같은 내용)
-- ============================================================
-- ============================================================
--  인문고전 북클럽 · 2026-12-16 (지영님 5가지 수정)
--  · 1) 학생에게 보여줄 도서목록: 이미 있던 visible_stages 필터를 화면에서 쉽게 (프론트)
--  · 2) 학생 문집 최신순: 수업날짜가 비면 반 책의 읽은 날짜(read_on)로 (여기 + 프론트)
--  · 3) 문집 '함께 읽은 책' 순서: 읽은 날짜 순 (프론트)
--  · 4) 학생 반 입장 교사 승인제 (여기)
--  · 5) 교사 신청서 삭제 (여기)
--  이 파일은 지금 DB의 함수 정의를 그대로 받아 고친 것입니다(build_final.py).
-- ============================================================

begin;

-- ---------- 1. 학생 승인 칸 ----------
alter table public.students add column if not exists is_approved boolean not null default true;
create index if not exists students_pending_idx on public.students (class_id) where not is_approved;

-- ---------- 2. 승인 전 학생 막는 문 ----------
create or replace function public._student_gate(p_code text, p_name text)
returns void language plpgsql security definer
set search_path = public as $$
declare c public.classes; ok boolean;
begin
  c := public._class_by_code(p_code);
  select s.is_approved into ok
    from public.students s
   where s.class_id = c.id
     and lower(trim(s.name)) = lower(trim(coalesce(p_name, '')))
   limit 1;
  if ok is false then
    raise exception '선생님 승인을 기다리고 있어요. 선생님이 허락하면 같은 반 코드와 이름으로 다시 들어와 주세요.' using errcode='P0001';
  end if;
end $$;

-- ---------- 3. 교사: 학생 신청 허락 / 거절 ----------
create or replace function public.teacher_student_approve(p_name text, p_code text,
  p_class_id uuid, p_student_id uuid, p_approve boolean default true)
returns json language plpgsql security definer
set search_path = public as $$
declare t public.teachers; s public.students;
begin
  t := public.t_check(p_name, p_code);
  if not exists (select 1 from public.classes c where c.id = p_class_id and c.teacher_id = t.id) then
    raise exception '반을 찾을 수 없습니다.' using errcode='P0001';
  end if;
  select * into s from public.students where id = p_student_id and class_id = p_class_id;
  if s.id is null then
    raise exception '학생을 찾을 수 없습니다.' using errcode='P0001';
  end if;
  if coalesce(p_approve, true) then
    update public.students set is_approved = true where id = s.id;
    return json_build_object('ok', true, 'name', s.name, 'approved', true);
  end if;
  delete from public.students where id = s.id;
  return json_build_object('ok', true, 'name', s.name, 'approved', false);
end $$;

grant execute on function public.teacher_student_approve(text, text, uuid, uuid, boolean) to anon, authenticated;

-- ---------- 4. 교사 신청서 삭제 (대표 선생님) ----------
--  반·아이들 글이 없는 신청서  → 흔적 없이 완전 삭제
--  반이나 아이들 글이 있는 계정 → 계정만 탈퇴 처리(반·명단·아이들 글은 보관, 개인 자료만 정리)
create or replace function public.teacher_admin_delete(p_name text, p_code text, p_teacher_id uuid)
returns json language plpgsql security definer
set search_path = public, extensions as $$
declare t public.teachers; target public.teachers;
  n_classes int; n_students int; n_writings int; n_books int; n_materials int;
  n_quizzes int; n_sessions int; n_lists int; new_name text;
begin
  t := public.t_check(p_name, p_code);
  if not coalesce(t.is_admin, false) then
    raise exception '대표 선생님만 신청서를 지울 수 있어요.' using errcode='P0001';
  end if;
  select * into target from public.teachers where id = p_teacher_id;
  if target.id is null then
    raise exception '선생님을 찾을 수 없습니다.' using errcode='P0001';
  end if;
  if target.id = t.id then
    raise exception '내 계정은 지울 수 없어요.' using errcode='P0001';
  end if;
  if coalesce(target.is_admin, false) then
    raise exception '대표 선생님은 지울 수 없어요.' using errcode='P0001';
  end if;

  select count(*) into n_classes  from public.classes where teacher_id = target.id;
  select count(*) into n_students from public.students s join public.classes c on c.id = s.class_id where c.teacher_id = target.id;
  select count(*) into n_writings from public.writings w join public.classes c on c.id = w.class_id where c.teacher_id = target.id;
  select count(*) into n_books    from public.books where owner_teacher_id = target.id;
  select count(*) into n_materials from public.materials where teacher_id = target.id;
  select count(*) into n_quizzes  from public.quizzes where teacher_id = target.id;
  select count(*) into n_sessions from public.quiz_sessions where teacher_id = target.id;
  select count(*) into n_lists    from public.teacher_lists where teacher_id = target.id;

  if n_classes = 0 then
    delete from public.materials where teacher_id = target.id;
    delete from public.quizzes  where teacher_id = target.id;
    delete from public.books    where owner_teacher_id = target.id;
    delete from public.teacher_lists where teacher_id = target.id;
    delete from public.teacher_hidden_books where teacher_id = target.id;
    delete from public.teachers where id = target.id;
    return json_build_object('ok', true, 'mode', 'deleted', 'name', target.name,
      'classes_kept', 0, 'students_kept', 0, 'writings_kept', 0,
      'books', n_books, 'materials', n_materials, 'quizzes', n_quizzes,
      'quiz_sessions', n_sessions, 'lists', n_lists);
  end if;

  delete from public.materials where teacher_id = target.id;
  delete from public.quizzes  where teacher_id = target.id;
  delete from public.books    where owner_teacher_id = target.id;
  delete from public.teacher_lists where teacher_id = target.id;

  new_name := target.name || ' (탈퇴 ' || to_char(now() at time zone 'Asia/Seoul', 'YYYYMMDD')
              || ' ' || substr(target.id::text, 1, 4) || ')';
  update public.teachers
     set name = new_name,
         withdrawn_at = now(),
         is_approved = false,
         code_hash = md5(random()::text || clock_timestamp()::text),
         salt = md5(random()::text || clock_timestamp()::text),
         bio = null,
         updated_at = now()
   where id = target.id;

  return json_build_object('ok', true, 'mode', 'withdrawn', 'name', new_name,
    'classes_kept', n_classes, 'students_kept', n_students, 'writings_kept', n_writings,
    'books', n_books, 'materials', n_materials, 'quizzes', n_quizzes,
    'quiz_sessions', n_sessions, 'lists', n_lists);
end $$;

grant execute on function public.teacher_admin_delete(text, text, uuid) to anon, authenticated;


-- ---------- 학생 입장: 처음이면 승인 대기 ----------
CREATE OR REPLACE FUNCTION public.student_join(p_code text, p_name text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c public.classes; t public.teachers; v_ok boolean;
begin
  c := public._class_by_code(p_code);
  if length(trim(coalesce(p_name,''))) < 1 then
    raise exception '이름을 입력해 주세요.' using errcode='P0001';
  end if;
  insert into public.students (class_id, name, is_approved) values (c.id, trim(p_name), false)
  on conflict (class_id, name) do nothing;
  select coalesce(s.is_approved, false) into v_ok
    from public.students s
   where s.class_id = c.id and lower(trim(s.name)) = lower(trim(p_name))
   limit 1;
  if not coalesce(v_ok, false) then
    select * into t from public.teachers where id = c.teacher_id;
    return json_build_object(
      'pending', true, 'class_id', c.id, 'class_name', c.name,
      'teacher_name', coalesce(t.name, ''), 'schedule', coalesce(c.schedule, ''),
      'description', coalesce(c.description, ''));
  end if;
  select * into t from public.teachers where id = c.teacher_id;
  return json_build_object(
    'class_id', c.id, 'class_name', c.name, 'description', c.description,
    'schedule', c.schedule, 'teacher_name', t.name,
    'started_on', (select s.started_on from public.students s
                    where s.class_id = c.id
                      and lower(trim(s.name)) = lower(trim(p_name)) limit 1),
    'writing_count', (select count(*) from public.writings w where w.class_id = c.id),
    'students', coalesce((select json_agg(s.name order by s.name) from public.students s where s.class_id = c.id), '[]'::json),
    'notices', coalesce((select json_agg(json_build_object(
                    'id', n.id, 'title', n.title, 'body', n.body, 'pinned', n.pinned,
                    'created_at', n.created_at, 'updated_at', n.updated_at)
                  order by n.pinned desc, n.created_at desc)
                 from public.class_notices n
                where n.class_id = c.id), '[]'::json)
  );
end $function$;

grant execute on function public.student_join(text, text) to anon, authenticated;

-- ---------- 명단: 승인 여부 함께 ----------
CREATE OR REPLACE FUNCTION public.class_roster(p_name text, p_code text, p_class_id uuid)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  if not exists (select 1 from public.classes where id = p_class_id and teacher_id = t.id) then
    raise exception '반을 찾을 수 없습니다.' using errcode='P0001';
  end if;
  return coalesce((
    select json_agg(json_build_object(
      'id', s.id, 'name', s.name, 'created_at', s.created_at, 'started_on', s.started_on,
      'is_approved', coalesce(s.is_approved, true),
      'writing_count', (select count(*) from public.writings w
                         where w.class_id = s.class_id and w.student_name = s.name)
    ) order by s.name)
    from public.students s where s.class_id = p_class_id), '[]'::json);
end $function$;

grant execute on function public.class_roster(text, text, uuid) to anon, authenticated;

-- ---------- 반 목록: 승인 대기 인원 ----------
CREATE OR REPLACE FUNCTION public.class_list(p_name text, p_code text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare t public.teachers;
begin
  t := public.t_check(p_name, p_code);
  return coalesce((
    select json_agg(x order by x.created_at)
    from (
      select c.id, c.name, c.join_code, coalesce(c.description,'') as description,
             coalesce(c.schedule,'') as schedule, c.created_at,
             coalesce(c.is_goyeose, false) as is_goyeose,
             coalesce(c.goyeose_season, '') as goyeose_season,
             coalesce(to_json(c.visible_stages), '[]'::json) as visible_stages,
             (select count(*) from public.students s where s.class_id = c.id) as student_count,
             (select count(*) from public.students s where s.class_id = c.id
               and not coalesce(s.is_approved, true)) as pending_count,
             (select count(*) from public.writings w where w.class_id = c.id) as writing_count,
             (select count(*) from public.quiz_sessions q where q.class_id = c.id) as quiz_count
        from public.classes c
       where c.teacher_id = t.id
    ) x), '[]'::json);
end $function$;

grant execute on function public.class_list(text, text) to anon, authenticated;

-- ---------- 교사가 명단에 넣은 학생은 바로 승인 ----------
CREATE OR REPLACE FUNCTION public.student_add(p_name text, p_code text, p_class_id uuid, p_student text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare t public.teachers; s public.students;
begin
  t := public.t_check(p_name, p_code);
  if not exists (select 1 from public.classes where id = p_class_id and teacher_id = t.id) then
    raise exception '반을 찾을 수 없습니다.' using errcode='P0001';
  end if;
  insert into public.students (class_id, name, is_approved) values (p_class_id, trim(p_student), true)
  on conflict (class_id, name) do update set name = excluded.name, is_approved = true
  returning * into s;
  return json_build_object('id', s.id, 'name', s.name);
end $function$;

grant execute on function public.student_add(text, text, uuid, text) to anon, authenticated;

-- ---------- 내 글: 승인 게이트 + 수업날짜 보정 ----------
CREATE OR REPLACE FUNCTION public.my_writings(p_code text, p_name text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c public.classes;
begin
  c := public._class_by_code(p_code);
  perform public._student_gate(p_code, p_name);
  return coalesce((
    select json_agg(json_build_object(
      'id', w.id, 'student_name', w.student_name, 'kind', w.kind, 'round', w.round,
      'page', w.page, 'content', w.content, 'session_date', w.session_date, 'created_at', w.created_at,
      'book_title', coalesce(nullif(w.book_title,''), b.title, ''), 'cover_url', b.cover_url,
      'book_id', w.book_id, 'mine', true, 'topic', coalesce(w.topic,''),
      'version', w.version, 'updated_at', w.updated_at,
      'teacher_comment', coalesce(w.teacher_comment,''), 'commented_at', w.commented_at,
      'read_on', cb.read_on
    ) order by coalesce(w.session_date, cb.read_on, w.created_at::date) asc, w.created_at asc)
    from public.writings w left join public.books b on b.id = w.book_id
    left join public.class_books cb on cb.class_id = w.class_id and cb.book_id = w.book_id
    where w.class_id = c.id and w.student_name = trim(p_name)
    limit 1000), '[]'::json);
end $function$;

-- ---------- 내 문집: 승인 게이트 + 날짜 보정 ----------
CREATE OR REPLACE FUNCTION public.student_anthology(p_code text, p_name text, p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c public.classes; tname text; tt text;
begin
  c := public._class_by_code(p_code);
  perform public._student_gate(p_code, p_name);
  tname := trim(p_name);
  select te.name into tt from public.teachers te where te.id = c.teacher_id;
  return json_build_object(
    'class', json_build_object('id', c.id, 'name', c.name, 'description', c.description, 'schedule', c.schedule),
    'teacher', coalesce(tt, ''),
    'from', p_from, 'to', p_to,
    'count', (select count(*) from public.writings w
                left join public.class_books cb on cb.class_id = w.class_id and cb.book_id = w.book_id
               where w.class_id = c.id and w.student_name = tname
               and (p_from is null or coalesce(w.session_date, cb.read_on, w.created_at::date) >= p_from)
               and (p_to is null or coalesce(w.session_date, cb.read_on, w.created_at::date) <= p_to)),
    'students', json_build_array(json_build_object(
      'name', tname,
      'n', (select count(*) from public.writings w where w.class_id = c.id and w.student_name = tname))),
    'entries', coalesce((select json_agg(e order by e.book_title, e.d) from (
        select w.id, w.student_name, w.kind, w.round, w.page, w.content,
               coalesce(w.topic,'') as topic, w.teacher_comment,
               coalesce(nullif(w.book_title,''), b.title, '') as book_title,
               b.author, b.publisher, b.cover_url, b.stage,
               coalesce(w.session_date, cb.read_on, w.created_at::date) as d, cb.read_on
          from public.writings w left join public.books b on b.id = w.book_id
          left join public.class_books cb on cb.class_id = w.class_id and cb.book_id = w.book_id
         where w.class_id = c.id and w.student_name = tname
           and (p_from is null or coalesce(w.session_date, cb.read_on, w.created_at::date) >= p_from)
           and (p_to is null or coalesce(w.session_date, cb.read_on, w.created_at::date) <= p_to)) e), '[]'::json)
  );
end $function$;

-- ---------- 반 문집(교사): 날짜 보정 ----------
CREATE OR REPLACE FUNCTION public.anthology(p_name text, p_code text, p_class_id uuid, p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date, p_book_id uuid DEFAULT NULL::uuid, p_student text DEFAULT NULL::text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare t public.teachers; c public.classes;
begin
  t := public.t_check(p_name, p_code);
  select * into c from public.classes where id = p_class_id and teacher_id = t.id;
  if c.id is null then raise exception '반을 찾을 수 없습니다.' using errcode='P0001'; end if;
  return json_build_object(
    'class', json_build_object('id', c.id, 'name', c.name, 'description', c.description, 'schedule', c.schedule),
    'teacher', t.name,
    'from', p_from, 'to', p_to,
    'count', (select count(*) from public.writings w
                left join public.class_books cb on cb.class_id = w.class_id and cb.book_id = w.book_id
               where w.class_id = c.id
               and (p_book_id is null or w.book_id = p_book_id)
               and (p_student is null or w.student_name = p_student)
               and (p_from is null or coalesce(w.session_date, cb.read_on, w.created_at::date) >= p_from)
               and (p_to is null or coalesce(w.session_date, cb.read_on, w.created_at::date) <= p_to)),
    'students', coalesce((select json_agg(x order by x.name) from (
        select w.student_name as name, count(*) as n,
               min(coalesce(w.session_date, cb.read_on, w.created_at::date)) as first_date,
               max(coalesce(w.session_date, cb.read_on, w.created_at::date)) as last_date
          from public.writings w
          left join public.class_books cb on cb.class_id = w.class_id and cb.book_id = w.book_id
         where w.class_id = c.id
           and (p_book_id is null or w.book_id = p_book_id)
           and (p_student is null or w.student_name = p_student)
           and (p_from is null or coalesce(w.session_date, cb.read_on, w.created_at::date) >= p_from)
           and (p_to is null or coalesce(w.session_date, cb.read_on, w.created_at::date) <= p_to)
         group by w.student_name) x), '[]'::json),
    'entries', coalesce((select json_agg(e order by e.book_title, e.student_name, e.d) from (
        select w.id, w.student_name, w.kind, w.round, w.page, w.content,
               coalesce(w.topic,'') as topic, w.teacher_comment,
               coalesce(nullif(w.book_title,''), b.title, '') as book_title,
               b.author, b.publisher, b.cover_url, b.stage,
               coalesce(w.session_date, cb.read_on, w.created_at::date) as d, cb.read_on
          from public.writings w left join public.books b on b.id = w.book_id
          left join public.class_books cb on cb.class_id = w.class_id and cb.book_id = w.book_id
         where w.class_id = c.id
           and (p_book_id is null or w.book_id = p_book_id)
           and (p_student is null or w.student_name = p_student)
           and (p_from is null or coalesce(w.session_date, cb.read_on, w.created_at::date) >= p_from)
           and (p_to is null or coalesce(w.session_date, cb.read_on, w.created_at::date) <= p_to)) e), '[]'::json)
  );
end $function$;

-- ---------- 게이트: student_feed(text,text,integer) ----------
CREATE OR REPLACE FUNCTION public.student_feed(p_code text, p_name text, p_limit integer DEFAULT 100)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c public.classes;
begin
  c := public._class_by_code(p_code);
  perform public._student_gate(p_code, p_name);
  -- 프라이버시: 학생에게는 자기 글만 내려줍니다.
  return coalesce((
    select json_agg(json_build_object(
      'id', w.id, 'student_name', w.student_name, 'kind', w.kind, 'round', w.round,
      'page', w.page, 'content', w.content, 'session_date', w.session_date, 'created_at', w.created_at,
      'book_title', coalesce(nullif(w.book_title,''), b.title, ''), 'cover_url', b.cover_url,
      'book_id', w.book_id, 'mine', true, 'topic', coalesce(w.topic,''),
      'version', w.version, 'teacher_comment', coalesce(w.teacher_comment,''), 'commented_at', w.commented_at
    ) order by coalesce(w.session_date, w.created_at::date) desc, w.created_at desc)
    from public.writings w left join public.books b on b.id = w.book_id
    where w.class_id = c.id and w.student_name = trim(p_name)
    limit least(coalesce(p_limit,100), 300)), '[]'::json);
end $function$;

-- ---------- 게이트: student_submit(text,text,uuid,text,text,text,text,date,text,text) ----------
CREATE OR REPLACE FUNCTION public.student_submit(p_code text, p_name text, p_book_id uuid, p_kind text, p_content text, p_round text DEFAULT ''::text, p_page text DEFAULT ''::text, p_session_date date DEFAULT NULL::date, p_book_title text DEFAULT ''::text, p_topic text DEFAULT ''::text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c public.classes; w public.writings; bt text;
begin
  c := public._class_by_code(p_code);
  perform public._student_gate(p_code, p_name);
  if length(trim(coalesce(p_content,''))) < 1 then
    raise exception '내용을 입력해 주세요.' using errcode='P0001';
  end if;
  select title into bt from public.books where id = p_book_id;
  insert into public.writings (class_id, book_id, book_title, student_name, kind, round, page, content,
                               session_date, topic, source)
  values (c.id, p_book_id, coalesce(bt, nullif(p_book_title,''), ''),
          trim(p_name), coalesce(nullif(p_kind,''),'질문'), coalesce(p_round,''), coalesce(p_page,''),
          trim(p_content), coalesce(p_session_date, current_date), trim(coalesce(p_topic,'')), 'app')
  returning * into w;
  return json_build_object('id', w.id, 'created_at', w.created_at, 'version', w.version);
end $function$;

-- ---------- 게이트: student_delete(text,text,uuid) ----------
CREATE OR REPLACE FUNCTION public.student_delete(p_code text, p_name text, p_writing_id uuid)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c public.classes;
begin
  c := public._class_by_code(p_code);
  perform public._student_gate(p_code, p_name);
  delete from public.writings
   where id = p_writing_id and class_id = c.id and student_name = trim(p_name);
  if not found then raise exception '내가 쓴 글만 지울 수 있어요.' using errcode='P0001'; end if;
  return json_build_object('ok', true);
end $function$;

-- ---------- 게이트: writing_update(text,text,uuid,text,text,text,text,date,uuid,text,text) ----------
CREATE OR REPLACE FUNCTION public.writing_update(p_code text, p_name text, p_writing_id uuid, p_kind text DEFAULT NULL::text, p_content text DEFAULT NULL::text, p_round text DEFAULT NULL::text, p_page text DEFAULT NULL::text, p_session_date date DEFAULT NULL::date, p_book_id uuid DEFAULT NULL::uuid, p_book_title text DEFAULT NULL::text, p_topic text DEFAULT NULL::text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c public.classes; w public.writings; bt text; nb uuid;
        nk text; nc text; nt text; np text; nver int; nvs jsonb;
begin
  c := public._class_by_code(p_code);
  perform public._student_gate(p_code, p_name);
  select * into w from public.writings
   where id = p_writing_id and class_id = c.id and student_name = trim(p_name);
  if w.id is null then raise exception '내가 쓴 글만 고칠 수 있어요.' using errcode='P0001'; end if;
  if p_content is not null and length(trim(p_content)) < 1 then
    raise exception '내용을 입력해 주세요.' using errcode='P0001';
  end if;
  nb := coalesce(p_book_id, w.book_id);
  select title into bt from public.books where id = nb;

  nk  := coalesce(nullif(p_kind,''), w.kind);
  nc  := coalesce(nullif(trim(coalesce(p_content,'')),''), w.content);
  nt  := case when p_topic is null then coalesce(w.topic,'') else trim(p_topic) end;
  np  := case when p_page is null then coalesce(w.page,'') else coalesce(p_page,'') end;
  nver := w.version;
  nvs  := coalesce(w.versions, '[]'::jsonb);

  -- 글쓰기: 내용이나 주제가 실제로 바뀌면 이전 원고를 남기고 수정본 번호를 올립니다.
  if nk = '글쓰기' then
    if w.kind <> '글쓰기' then
      nver := 1; nvs := '[]'::jsonb;
    elsif nc is distinct from w.content or nt is distinct from coalesce(w.topic,'') then
      nvs := nvs || jsonb_build_object(
        'version', w.version, 'topic', coalesce(w.topic,''), 'content', w.content,
        'page', coalesce(w.page,''), 'session_date', w.session_date, 'saved_at', w.updated_at);
      nver := w.version + 1;
    end if;
  end if;

  update public.writings set
    kind = nk,
    content = nc,
    round = coalesce(p_round, round),
    page = np,
    session_date = coalesce(p_session_date, session_date),
    topic = nt,
    book_id = nb,
    book_title = coalesce(bt, nullif(coalesce(p_book_title,''),''), book_title, ''),
    version = nver,
    versions = nvs,
    updated_at = now()
  where id = w.id
  returning * into w;
  return json_build_object('id', w.id, 'version', w.version);
end $function$;

-- ---------- 게이트: student_class_books(text,text) ----------
CREATE OR REPLACE FUNCTION public.student_class_books(p_code text, p_student_name text DEFAULT NULL::text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c public.classes; v_started_on date;
begin
  c := public._class_by_code(p_code);
  perform public._student_gate(p_code, p_student_name);
  if p_student_name is not null and length(trim(p_student_name)) > 0 then
    select s.started_on into v_started_on
      from public.students s
     where s.class_id = c.id
       and lower(trim(s.name)) = lower(trim(p_student_name))
     limit 1;
  end if;
  if exists (select 1 from public.class_books where class_id = c.id) then
    return coalesce((
      select json_agg(json_build_object(
        'id', cb.id, 'seq', cb.seq, 'read_on', cb.read_on, 'note', cb.note,
        'writing_topic', coalesce(cb.writing_topic, ''),
        'book_id', coalesce(cb.book_id, b.id), 'title', coalesce(nullif(b.title,''), cb.title),
        'author', b.author, 'publisher', b.publisher, 'pages', b.pages, 'genre', b.genre,
        'cover_url', b.cover_url, 'stage', b.stage
      ) order by cb.seq nulls last, cb.read_on nulls last, cb.title)
      from public.class_books cb left join public.books b on b.id = cb.book_id
      where cb.class_id = c.id and not cb.archived
        and (v_started_on is null or cb.read_on is null or cb.read_on >= v_started_on)), '[]'::json);
  end if;
  -- 반별 목록이 없으면 글쓰기 기록에서 읽은 책을 뽑아 씁니다.
  return coalesce((
    select json_agg(json_build_object(
      'id', b.id, 'seq', x.seq, 'read_on', x.first_date, 'note', '', 'writing_topic', '',
      'book_id', b.id, 'title', b.title, 'author', b.author, 'publisher', b.publisher,
      'pages', b.pages, 'genre', b.genre, 'cover_url', b.cover_url, 'stage', b.stage
    ) order by x.first_date nulls last, b.title)
    from (
      select w.book_id, min(coalesce(w.session_date, w.created_at::date)) as first_date,
             row_number() over (order by min(coalesce(w.session_date, w.created_at::date))) as seq
        from public.writings w
       where w.class_id = c.id and w.book_id is not null
       group by w.book_id) x
    join public.books b on b.id = x.book_id
    where (v_started_on is null or x.first_date is null or x.first_date >= v_started_on)), '[]'::json);
end $function$;

-- ---------- 게이트: student_books(text,text) ----------
CREATE OR REPLACE FUNCTION public.student_books(p_code text, p_name text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c public.classes;
begin
  c := public._class_by_code(p_code);
  perform public._student_gate(p_code, p_name);
  return coalesce((
    select json_agg(json_build_object(
      'id', b.id, 'title', b.title, 'author', b.author, 'publisher', b.publisher,
      'pages', b.pages, 'genre', b.genre,
      'cover_url', b.cover_url, 'stage', b.stage,
      'class_count', (select count(*) from public.writings w where w.class_id = c.id and w.book_id = b.id)
    ) order by (select count(*) from public.writings w where w.class_id = c.id and w.book_id = b.id) desc, b.title)
    from public.books b
    where (b.owner_teacher_id is null or b.owner_teacher_id = c.teacher_id)
      and (c.visible_stages is null
           or cardinality(c.visible_stages) = 0
           or b.stage = any(c.visible_stages))
      and not exists (select 1 from public.teacher_hidden_books hb
                       where hb.teacher_id = c.teacher_id and hb.book_id = b.id)), '[]'::json);
end $function$;

-- ---------- 게이트: quiz_join(uuid,text,text) ----------
CREATE OR REPLACE FUNCTION public.quiz_join(p_session_id uuid, p_code text, p_name text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c public.classes; s public.quiz_sessions; p public.quiz_players;
begin
  c := public._class_by_code(p_code);
  perform public._student_gate(p_code, p_name);
  select * into s from public.quiz_sessions where id = p_session_id and class_id = c.id;
  if s.id is null then raise exception '진행 중인 퀴즈를 찾을 수 없습니다.' using errcode='P0001'; end if;
  if s.status = 'ended' then
    return json_build_object('ended', true, 'title', s.title);
  end if;
  insert into public.quiz_players (session_id, name) values (s.id, trim(p_name))
  on conflict (session_id, name) do update set last_seen = now()
  returning * into p;
  return json_build_object('player_id', p.id, 'name', p.name, 'session_id', s.id, 'title', s.title);
end $function$;

-- ---------- 게이트: quiz_my_state(uuid,text,text) ----------
CREATE OR REPLACE FUNCTION public.quiz_my_state(p_session_id uuid, p_code text, p_name text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c public.classes; s public.quiz_sessions; p public.quiz_players; q jsonb; n int;
begin
  c := public._class_by_code(p_code);
  perform public._student_gate(p_code, p_name);
  select * into s from public.quiz_sessions where id = p_session_id and class_id = c.id;
  if s.id is null then raise exception '퀴즈를 찾을 수 없습니다.' using errcode='P0001'; end if;
  select * into p from public.quiz_players where session_id = s.id and name = trim(p_name);
  if p.id is null then
    return json_build_object('joined', false, 'status', s.status, 'title', s.title);
  end if;
  update public.quiz_players set last_seen = now() where id = p.id;
  q := s.questions -> s.current_index;
  n := jsonb_array_length(s.questions);
  -- 정답은 공개(reveal)되었거나 끝났을 때만 알려 줍니다.
  if not (s.reveal or s.status = 'ended') then
    q := q - 'answer';
  end if;
  return json_build_object(
    'joined', true, 'status', s.status, 'title', s.title,
    'current_index', s.current_index, 'question_count', n, 'reveal', s.reveal,
    'question', q,
    'my_answer', (select a.choice from public.quiz_answers a
                   where a.session_id = s.id and a.player_id = p.id and a.q_index = s.current_index),
    'my_score', p.score,
    'answer_count', (select count(*) from public.quiz_players x where x.session_id = s.id),
    'answered_count', (select count(*) from public.quiz_answers a
                        where a.session_id = s.id and a.q_index = s.current_index),
    'leaders', coalesce((select json_agg(json_build_object('name', x.name, 'score', x.score) order by x.score desc, x.joined_at)
                         from (select * from public.quiz_players y where y.session_id = s.id order by y.score desc, y.joined_at limit 5) x), '[]'::json)
  );
end $function$;

-- ---------- 게이트: quiz_answer(uuid,text,text,integer,integer) ----------
CREATE OR REPLACE FUNCTION public.quiz_answer(p_session_id uuid, p_code text, p_name text, p_q_index integer, p_choice integer)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c public.classes; s public.quiz_sessions; p public.quiz_players;
        correct int; ok boolean; existed uuid;
begin
  c := public._class_by_code(p_code);
  perform public._student_gate(p_code, p_name);
  select * into s from public.quiz_sessions where id = p_session_id and class_id = c.id;
  if s.id is null then raise exception '퀴즈를 찾을 수 없습니다.' using errcode='P0001'; end if;
  if s.status <> 'running' then raise exception '지금은 답할 수 없어요.' using errcode='P0001'; end if;
  select * into p from public.quiz_players where session_id = s.id and name = trim(p_name);
  if p.id is null then raise exception '먼저 퀴즈에 참여해 주세요.' using errcode='P0001'; end if;
  correct := (s.questions -> p_q_index ->> 'answer')::int;
  ok := (p_choice = correct);
  select id into existed from public.quiz_answers
   where session_id = s.id and player_id = p.id and q_index = p_q_index;
  if existed is null then
    insert into public.quiz_answers (session_id, player_id, q_index, choice, is_correct)
    values (s.id, p.id, p_q_index, p_choice, ok);
    if ok then update public.quiz_players set score = score + 1 where id = p.id; end if;
  else
    update public.quiz_answers set choice = p_choice, is_correct = ok, answered_at = now()
     where id = existed;
    -- 점수 재계산
    update public.quiz_players set score = (select count(*) from public.quiz_answers a
                                             where a.player_id = p.id and a.is_correct)
     where id = p.id;
  end if;
  return json_build_object('ok', true, 'q_index', p_q_index);
end $function$;

commit;
