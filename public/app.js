import { icon } from './icons.js';
import { dependencyRoute } from './gantt.js';
import {
  newId, colors, dayNumber, isoDate, calendarDate, today, monday, shortDate, fullDate,
  sampleProject, emptyProject, schedule, dateBounds, projectStats, readBackup, makeCsv,
} from './schedule.js';

const STORAGE = 'moc-projects-v1';
const app = document.querySelector('#app');
const editor = document.querySelector('#editor');
const backupInput = document.querySelector('#backup-input');
const toastArea = document.querySelector('#toast');
const zooms = { day: { label: 'Ngày', days: 14, step: 7 }, week: { label: 'Tuần', days: 21, step: 7 }, month: { label: 'Tháng', days: 63, step: 28 } };
const filters = { all: 'Tất cả công việc', active: 'Đang thực hiện', done: 'Đã hoàn thành', todo: 'Chưa bắt đầu', milestones: 'Chỉ cột mốc' };
const phaseHeight = 30;
const taskHeight = 36;
const currentDay = today();
const defaultRange = () => monday(currentDay) - 7;
const escape = (text) => String(text ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);
const normalize = (text) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd');

function readState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE));
    if (Array.isArray(saved?.projects) && saved.projects.length) return saved;
  } catch {
    // A workspace can still run when browser storage is unavailable.
  }
  return { projects: [sampleProject()], selectedId: 'atlas' };
}

let store = readState();
let view = 'gantt';
let zoom = 'week';
let rangeStart = defaultRange();
let filter = 'all';
let query = '';
let menu = '';
let mobileNav = false;
let folded = new Set();
let toastTimeout;
let dialogEntity;
let dialogMode;
let suppressBarClick = false;
let savedLocally = true;

const project = () => store.projects.find((item) => item.id === store.selectedId) ?? store.projects[0];
const phaseStyle = (phase) => {
  const color = colors[phase.color] ?? colors.clay;
  return `--phase-ink:${color.ink};--phase-fill:${color.fill};--phase-soft:${color.soft}`;
};

function notify(message, type = 'success') {
  clearTimeout(toastTimeout);
  toastArea.innerHTML = `<div class="toast ${type}">${icon(type === 'success' ? 'checkCircle' : 'help', 18)}<span>${escape(message)}</span></div>`;
  toastTimeout = setTimeout(() => { toastArea.textContent = ''; }, 4000);
}

function persist() {
  try {
    localStorage.setItem(STORAGE, JSON.stringify(store));
    savedLocally = true;
  } catch {
    savedLocally = false;
    notify('Trình duyệt chưa lưu được thay đổi. Bạn có thể tải tệp sao lưu JSON.', 'error');
  }
}

function setProject(next) {
  schedule(next);
  store = { ...store, projects: store.projects.map((item) => item.id === next.id ? next : item) };
  persist();
}

function dateLabel(bounds) {
  if (!bounds) return 'Chưa có lịch';
  if (bounds.start === bounds.end) return fullDate(bounds.start);
  const sameYear = calendarDate(bounds.start).getUTCFullYear() === calendarDate(bounds.end).getUTCFullYear();
  return `${sameYear ? shortDate(bounds.start) : fullDate(bounds.start)} – ${fullDate(bounds.end)}`;
}

function selectProject(id) {
  store.selectedId = id;
  persist();
  const bounds = dateBounds(schedule(project()));
  rangeStart = bounds ? monday(bounds.start) : defaultRange();
  query = '';
  filter = 'all';
  folded = new Set();
  mobileNav = false;
  view = 'gantt';
}

const pageButton = (mode, label, symbol) => `<button class="nav-item ${view === mode ? 'active' : ''}"
  data-action="view" data-mode="${mode}" ${view === mode ? 'aria-current="page"' : ''}>
  ${icon(symbol, 18)}<span>${label}</span>${view === mode ? '<span class="active-dot"></span>' : ''}
</button>`;

function sidebar(item) {
  return `
    ${mobileNav ? '<button class="nav-scrim" data-action="mobile-nav" aria-label="Đóng điều hướng"></button>' : ''}
    <aside class="sidebar ${mobileNav ? 'nav-open' : ''}">
      <a class="brand" href="./" aria-label="Mốc · Quản lý tiến độ">
        <span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></span>
        <span class="brand-name">mốc<span>.</span><small>QUẢN LÝ TIẾN ĐỘ</small></span>
      </a>
      <nav class="main-nav" aria-label="Không gian làm việc">
        <div class="nav-label">KHÔNG GIAN LÀM VIỆC</div>
        ${pageButton('overview', 'Tổng quan', 'grid')}
        ${pageButton('gantt', 'Lịch trình', 'gantt')}
        ${pageButton('list', 'Công việc', 'list')}
      </nav>
      <section class="project-nav" aria-label="Dự án">
        <div class="nav-label project-label">DỰ ÁN <button class="icon-btn nav-plus" data-action="new-project" title="Tạo dự án" aria-label="Tạo dự án">${icon('plus', 16)}</button></div>
        <div class="project-items">
          ${store.projects.map((entry) => `<button class="nav-item project-item ${entry.id === item.id ? 'project-active' : ''}"
            data-action="project" data-id="${escape(entry.id)}" title="${escape(entry.name)}" ${entry.id === item.id ? 'aria-current="true"' : ''}>
            <i class="project-color" style="${phaseStyle(entry)}"></i><span>${escape(entry.name)}</span>
          </button>`).join('')}
        </div>
        <button class="nav-item new-project" data-action="new-project">${icon('plus', 17)}<span>Dự án mới</span></button>
      </section>
      <div class="sidebar-bottom">
        <button class="nav-item help-button" data-action="help">${icon('help', 18)}<span>Hướng dẫn</span></button>
        <div class="workspace">
          <span class="workspace-avatar">${icon('user', 16)}</span><span><strong>Không gian cá nhân</strong><small>Dữ liệu trên thiết bị</small></span>
        </div>
      </div>
    </aside>`;
}

function topbar(item) {
  return `<header class="topbar">
    <button class="icon-btn mobile-menu" data-action="mobile-nav" aria-label="Điều hướng">${icon('menu')}</button>
    <div class="breadcrumbs">${icon('folder', 16)} <span>Dự án</span> ${icon('chevronRight', 13)} <strong>${escape(item.name)}</strong></div>
    <div class="top-actions">
      <span class="save-state ${savedLocally ? '' : 'save-error'}">${icon(savedLocally ? 'checkCircle' : 'help', 15)} ${savedLocally ? 'Đã lưu cục bộ' : 'Chưa lưu'}</span>
      <div class="menu-anchor">
        <button class="btn" data-action="menu" data-menu="export" aria-expanded="${menu === 'export'}">${icon('download', 16)} <span>Xuất dữ liệu</span> ${icon('chevronDown', 13)}</button>
        ${menu === 'export' ? `<div class="popover right">
          <button data-action="export-pdf">${icon('download', 16)} Xuất lịch (.pdf)</button>
          <button data-action="export-csv">${icon('download', 16)} Xuất lịch (.csv)</button>
          <button data-action="export-json">${icon('download', 16)} Sao lưu dự án (.json)</button>
          <button data-action="import">${icon('upload', 16)} Nhập bản sao lưu</button>
        </div>` : ''}
      </div>
    </div>
  </header>`;
}

function projectHeading(item, bounds) {
  return `<section class="project-heading">
    <div class="project-headline">
      <div class="project-emblem" style="${phaseStyle(item)}">${icon('gantt', 26)}</div>
      <div class="project-copy"><h1>${escape(item.name)}</h1>
        ${item.description ? `<p>${escape(item.description)}</p>` : ''}
      </div>
    </div>
    <div class="project-heading-right">
      <div class="heading-actions">
        <button class="btn btn-edit" data-action="edit-project" aria-label="Chỉnh sửa dự án" title="Chỉnh sửa dự án">${icon('edit', 17)}</button>
        <button class="btn primary" data-action="new-task">${icon('plus', 18)} Công việc mới</button>
      </div>
      <span class="project-dates">${icon('calendar', 15)}${dateLabel(bounds)}</span>
    </div>
  </section>`;
}

function statsPanel(item, tasks) {
  const totals = projectStats(tasks);
  const cards = [
    { label: 'Tiến độ tổng thể', value: totals.progress + '%', symbol: 'target', color: 'clay', sub: `<div class="stat-progress" role="progressbar" aria-label="Tiến độ tổng thể" aria-valuenow="${totals.progress}"><i style="width:${totals.progress}%"></i></div>` },
    { label: 'Công việc', value: tasks.length, symbol: 'layers', color: 'neutral', sub: `<span>${item.phases.length} giai đoạn</span>` },
    { label: 'Đã hoàn thành', value: `${totals.complete}<span class="stat-fraction"> / ${tasks.length}</span>`, symbol: 'checkCircle', color: 'green', sub: `<span>${tasks.length - totals.complete} việc còn lại</span>` },
    { label: 'Cột mốc', value: totals.milestones.length, symbol: 'flag', color: 'blue', sub: `<span>${totals.milestones.filter((task) => task.progress === 100).length} đã đạt</span>` },
  ];
  return `<section class="stats" aria-label="Tóm tắt dự án">
    ${cards.map((card) => `<article class="stat">
      <span class="stat-label">${card.label}</span>
      <span class="stat-icon ${card.color}">${icon(card.symbol, 18)}</span>
      <div class="stat-data"><strong>${card.value}</strong>${card.sub}</div>
    </article>`).join('')}
  </section>`;
}

function buildRows(item, tasks) {
  const result = [];
  const search = normalize(query.trim());
  for (const phase of item.phases) {
    const members = tasks.filter((task) => task.phase === phase.id);
    const visible = members.filter((task) => {
      const matches = !search || normalize([task.name, task.owner, phase.name].join(' ')).includes(search);
      const status = task.progress === 100 ? 'done' : task.progress > 0 ? 'active' : 'todo';
      return matches && (filter === 'all' || filter === status || filter === 'milestones' && task.milestone);
    });
    if ((search || filter !== 'all') && !visible.length) continue;
    result.push({ phase, bounds: dateBounds(members), count: members.length, height: phaseHeight });
    if (!folded.has(phase.id) || search || filter !== 'all') {
      for (const task of visible) result.push({ phase, task, height: taskHeight, index: tasks.indexOf(task) + 1 });
    }
  }
  return result;
}

function boardHeader() {
  return `<div class="board-heading">
    <h2>Kế hoạch tiến độ</h2>
    <div class="view-toggle" aria-label="Chế độ hiển thị">
      <button class="${view === 'gantt' ? 'selected' : ''}" data-action="view" data-mode="gantt" aria-pressed="${view === 'gantt'}">${icon('gantt', 16)} Gantt</button>
      <button class="${view === 'list' ? 'selected' : ''}" data-action="view" data-mode="list" aria-pressed="${view === 'list'}">${icon('list', 16)} Danh sách</button>
    </div>
  </div>`;
}

function toolbar() {
  const end = rangeStart + zooms[zoom].days - 1;
  return `<div class="board-tools">
    <div class="tools-left">
      <label class="search-field">${icon('search', 16)}<input id="search" type="search" placeholder="Tìm công việc…" aria-label="Tìm công việc" value="${escape(query)}"></label>
      <div class="menu-anchor">
        <button class="btn compact ${filter !== 'all' ? 'active-filter' : ''}" data-action="menu" data-menu="filter" aria-expanded="${menu === 'filter'}">${icon('filter', 16)} Lọc${filter !== 'all' ? '<span class="filter-dot"></span>' : ''}</button>
        ${menu === 'filter' ? `<div class="popover">${Object.entries(filters).map(([key, label]) => `
          <button class="${key === filter ? 'menu-selected' : ''}" data-action="filter" data-mode="${key}">${label}${key === filter ? icon('check', 15) : ''}</button>`).join('')}</div>` : ''}
      </div>
      <button class="btn compact phase-add" data-action="new-phase" title="Thêm giai đoạn">${icon('plus', 15)} <span>Giai đoạn</span></button>
    </div>
    ${view === 'gantt' ? `<div class="tools-right">
      <div class="range-controls">
        <button class="icon-btn" data-action="range" data-step="-1" title="Khoảng trước" aria-label="Khoảng trước">${icon('chevronLeft', 15)}</button>
        <span class="range-label">${shortDate(rangeStart)} – ${shortDate(end)}</span>
        <button class="icon-btn" data-action="range" data-step="1" title="Khoảng tiếp theo" aria-label="Khoảng tiếp theo">${icon('chevronRight', 15)}</button>
      </div>
      <button class="btn compact" data-action="today">${icon('calendar', 15)} Hôm nay</button>
      <label class="zoom-select"><span class="sr-only">Thang thời gian</span><select id="zoom">
        ${Object.entries(zooms).map(([key, value]) => `<option value="${key}" ${key === zoom ? 'selected' : ''}>${value.label}</option>`).join('')}
      </select>${icon('chevronDown', 13)}</label>
    </div>` : ''}
  </div>`;
}

function ownerPill(owner) {
  if (!owner.trim()) return '<span class="empty-owner">—</span>';
  const names = owner.trim().split(/\s+/);
  const initials = (names[0][0] + (names.length > 1 ? names.at(-1)[0] : '')).toUpperCase();
  const hue = [...owner].reduce((sum, char) => sum + char.codePointAt(0), 0) % 4;
  return `<span class="owner" title="${escape(owner)}"><span class="owner-avatar owner-${hue}" aria-hidden="true">${escape(initials)}</span><span class="owner-name">${escape(owner)}</span></span>`;
}

function taskRows(rows, list = false) {
  return rows.map(({ phase, task, count, index }) => {
    if (!task) {
      const collapsed = folded.has(phase.id) && !query.trim() && filter === 'all';
      return `<div class="task-row phase-row" style="${phaseStyle(phase)}" data-phase="${escape(phase.id)}">
        <button class="phase-collapse" data-action="fold" data-id="${escape(phase.id)}" aria-expanded="${!collapsed}">
          ${icon(collapsed ? 'chevronRight' : 'chevronDown', 14)}<span class="phase-dot"></span>
          <strong>${escape(phase.name)}</strong><small>${count}</small>
        </button>
        <button class="icon-btn phase-edit" data-action="edit-phase" data-id="${escape(phase.id)}" aria-label="Sửa giai đoạn ${escape(phase.name)}" title="Sửa giai đoạn">${icon('more', 16)}</button>
      </div>`;
    }
    return `<div class="task-row detail-row ${list ? 'list-grid' : 'gantt-grid'}" data-task="${escape(task.id)}">
      <button class="task-title" data-action="edit-task" data-id="${escape(task.id)}" title="${escape(task.name)}">
        <span class="task-index">${index}</span><span class="task-symbol ${task.milestone ? 'milestone-symbol' : ''}">${icon(task.milestone ? 'diamond' : 'box', 15)}</span>
        <span class="task-name">${escape(task.name)}</span>
      </button>
      <span>${ownerPill(task.owner)}</span>
      ${list ? `<span>${fullDate(task.start)}</span><span>${fullDate(task.end)}</span><span>${task.milestone ? '—' : task.duration + ' ngày'}</span>` : ''}
      <span class="row-progress ${task.progress === 100 ? 'done' : task.progress ? 'in-progress' : ''}">
        <span class="row-progress-track" aria-hidden="true"><i style="width:${task.progress}%"></i></span><span>${task.progress}%</span>
      </span>
    </div>`;
  }).join('');
}

function tableHeader(list = false) {
  return `<div class="table-header ${list ? 'list-grid' : 'gantt-grid'}">
    <span class="table-name"><span>#</span> Công việc</span><span>Phụ trách</span>
    ${list ? '<span>Bắt đầu</span><span>Kết thúc</span><span>Thời lượng</span>' : ''}
    <span>Tiến độ</span>
  </div>`;
}

function timelineHeader(days, dayCount) {
  const upper = [];
  const lower = [];
  const weekday = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  for (const [offset, day] of days.entries()) {
    const date = calendarDate(day);
    const month = date.getUTCMonth() + 1;
    const number = date.getUTCDate();
    const isWeekend = [0, 6].includes(date.getUTCDay());
    if (zoom === 'month') {
      if (offset === 0 || number === 1) upper.push({ offset, label: `Tháng ${month}, ${date.getUTCFullYear()}` });
      if (offset % 7 === 0) lower.push(`<span style="grid-column:span ${Math.min(7, dayCount - offset)}" class="${currentDay >= day && currentDay < day + 7 ? 'current-date' : ''}">${shortDate(day)}</span>`);
    } else {
      if (offset % 7 === 0) upper.push({ offset, label: `${String(number).padStart(2, '0')} Thg ${month}` });
      lower.push(`<span class="${isWeekend ? 'weekend' : ''} ${day === currentDay ? 'current-date' : ''}" title="${fullDate(day)}">
        ${zoom === 'day' ? `<small>${weekday[date.getUTCDay()]}</small>` : ''}<b>${String(number).padStart(2, '0')}</b>
      </span>`);
    }
  }
  return `<div class="timeline-header">
    <div class="date-cells upper">${upper.map((part, index) => `<span style="grid-column:span ${(upper[index + 1]?.offset ?? dayCount) - part.offset}">${part.label}</span>`).join('')}</div>
    <div class="date-cells lower">${lower.join('')}</div>
  </div>`;
}

function ganttChart(rows) {
  const dayCount = zooms[zoom].days;
  const days = Array.from({ length: dayCount }, (_, index) => rangeStart + index);
  const rightEdge = rangeStart + dayCount;
  const live = currentDay >= rangeStart && currentDay < rightEdge;
  const px = (day) => (day - rangeStart) * 1000 / dayCount;
  const display = new Map();
  let height = 0;
  const lineup = rows.map(({ phase, task, height: rowHeight, bounds }) => {
    const y = height + rowHeight / 2;
    height += rowHeight;
    const span = task ?? bounds;
    if (!span || span.end < rangeStart || span.start >= rightEdge) {
      return `<div class="chart-row ${task ? 'chart-detail' : 'chart-phase'}" style="height:${rowHeight}px"></div>`;
    }
    const left = Math.max(span.start, rangeStart);
    const right = Math.min(span.end + 1, rightEdge);
    const leftPosition = (left - rangeStart) / dayCount * 100;
    const width = (right - left) / dayCount * 100;
    if (!task) return `<div class="chart-row chart-phase" style="height:${rowHeight}px;${phaseStyle(phase)}">
      <span class="phase-bar" style="left:${leftPosition}%;width:${width}%"></span>
    </div>`;
    const start = px(task.start + (task.milestone ? .5 : .10));
    const end = px(task.milestone ? task.end + .5 : task.end + .90);
    display.set(task.id, { start, end, y, task });
    const label = `${task.name}, ${dateLabel(task)}, ${task.progress}%`;
    const progress = (task.end + 1 - task.start) * task.progress / 100;
    const fill = Math.max(0, Math.min(100, (task.start + progress - left) / (right - left) * 100));
    return `<div class="chart-row chart-detail" style="height:${rowHeight}px;${phaseStyle(phase)}">
      ${task.milestone ? `<button class="milestone-marker ${task.progress === 100 ? 'milestone-done' : ''}" data-action="edit-task" data-id="${escape(task.id)}" style="left:${leftPosition + width / 2}%;" title="${escape(label)}" aria-label="${escape(label)}"><i></i></button>`
      : `<button class="task-bar" data-status="${task.progress === 100 ? 'done' : task.progress > 0 ? 'active' : 'todo'}" data-action="edit-task" data-id="${escape(task.id)}" data-draggable style="left:${leftPosition}%;width:${width}%;" title="${escape(label)}" aria-label="${escape(label)}">
          <span class="bar-track"><i style="width:${fill}%"></i></span>
        </button>`}
    </div>`;
  }).join('');
  const links = [];
  for (const { start, y, task } of display.values()) {
    if (start < 0 || start > 1000) continue;
    for (const id of task.dependencies) {
      const source = display.get(id);
      if (!source || source.end < 0 || source.end > 1000) continue;
      const route = dependencyRoute(source, { start: start - 3, y }, 2.5);
      const path = route.map(([x, pointY], index) => `${index ? 'L' : 'M'}${x} ${pointY}`).join('');
      links.push(`<path d="${path}" marker-end="url(#gantt-arrow)"/>`);
    }
  }
  return `<div class="timeline" style="--day-count:${dayCount}">
    ${timelineHeader(days, dayCount)}
    <div class="timeline-body" style="height:${height}px">
      <div class="timeline-grid date-cells">${days.map((day, index) => `<span class="${[0, 6].includes(calendarDate(day).getUTCDay()) ? 'weekend' : ''} ${index % 7 === 0 ? 'week-start' : ''}"></span>`).join('')}</div>
      ${live ? `<div class="today-line" style="left:${(currentDay - rangeStart + .5) / dayCount * 100}%"></div>` : ''}
      ${links.length ? `<svg class="dependency-lines" width="100%" height="${height}" viewBox="0 0 1000 ${height}" preserveAspectRatio="none" aria-hidden="true"><defs>
        <marker id="gantt-arrow" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0 6 3 0 6" fill="#898a80" stroke="none"/></marker>
        </defs>${links.join('')}</svg>` : ''}
      <div class="timeline-rows">${lineup}</div>
    </div>
  </div>`;
}

function chartLegend() {
  return `<footer class="legend">
    <span><i class="legend-done"></i> Hoàn thành</span>
    <span><i class="legend-active"></i> Đang thực hiện</span>
    <span><i class="legend-planned"></i> Chưa bắt đầu</span>
    <span><i class="legend-milestone"></i> Cột mốc</span>
    <span><i class="legend-today"></i> Hôm nay</span>
    <span class="legend-calendar">${icon('calendar', 13)} Ngày lịch</span>
  </footer>`;
}

function boardBody(item, tasks) {
  const rows = buildRows(item, tasks);
  if (!rows.length) {
    return `<div class="empty-state">${icon('search', 25)}<strong>Không có công việc phù hợp</strong><button class="btn" data-action="clear-filter">Xóa bộ lọc</button></div>`;
  }
  const list = view === 'list';
  const chartMin = zoom === 'month' ? 390 : zooms[zoom].days * 24;
  return `<div class="board-scroll" role="region" tabindex="0" aria-label="${list ? 'Danh sách công việc' : 'Bảng biểu đồ Gantt'}">
    <div ${list ? 'class="list-view"' : `class="gantt-view" style="--timeline-min:${chartMin}px"`}>
      <div class="task-table">${tableHeader(list)}${taskRows(rows, list)}</div>
      ${list ? '' : ganttChart(rows)}
    </div>
  </div>
  ${!tasks.length ? `<div class="empty-state">${icon('gantt', 26)}<strong>Chưa có công việc</strong><button class="btn" data-action="new-task">${icon('plus', 16)} Thêm công việc</button></div>` : ''}
  ${list ? '' : chartLegend()}`;
}

function overview(item, tasks) {
  const upcoming = tasks.filter((task) => task.progress < 100).sort((a, b) => a.end - b.end).slice(0, 5);
  return `<section class="overview">
    <article class="overview-card"><header><h2>Tiến độ theo giai đoạn</h2><button class="btn compact" data-action="new-phase">${icon('plus', 16)} Giai đoạn</button></header>
      ${item.phases.map((phase) => {
        const entries = tasks.filter((task) => task.phase === phase.id);
        const total = projectStats(entries);
        return `<div class="phase-summary" style="${phaseStyle(phase)}"><button data-action="edit-phase" data-id="${escape(phase.id)}"><i class="phase-dot"></i><strong>${escape(phase.name)}</strong></button>
          <span>${total.complete}/${entries.length} hoàn thành</span><div class="phase-progress"><i style="width:${total.progress}%"></i></div><b>${total.progress}%</b></div>`;
      }).join('')}
    </article>
    <article class="overview-card"><header><h2>Hạn công việc</h2><button class="btn compact" data-action="view" data-mode="list">Xem công việc ${icon('arrowRight', 14)}</button></header>
      ${upcoming.length ? upcoming.map((task) => `<button class="upcoming" data-action="edit-task" data-id="${escape(task.id)}">
        <span class="upcoming-icon">${icon(task.milestone ? 'diamond' : 'calendar', 16)}</span><strong>${escape(task.name)}</strong>
        <span class="${task.end < currentDay ? 'overdue' : ''}">${fullDate(task.end)}</span>
      </button>`).join('') : '<p class="overview-empty">Chưa có công việc chờ hoàn thành.</p>'}
    </article>
  </section>`;
}

function render(options = {}) {
  const item = project();
  const tasks = schedule(item);
  const boardScroll = app.querySelector('.board-scroll')?.scrollLeft ?? 0;
  app.innerHTML = `${sidebar(item)}<main class="main">
    ${topbar(item)}
    <div class="content">
      ${projectHeading(item, dateBounds(tasks))}
      ${statsPanel(item, tasks)}
      ${view === 'overview' ? overview(item, tasks) : `<section class="board" aria-label="Kế hoạch tiến độ">
        ${boardHeader()}${toolbar()}<div id="board-body">${boardBody(item, tasks)}</div>
      </section>`}
    </div>
  </main>`;
  if (options.preserveScroll) {
    const frame = app.querySelector('.board-scroll');
    if (frame) frame.scrollLeft = boardScroll;
  }
  document.title = `${item.name} · Mốc`;
}

const optionsForColors = (selected) => Object.entries(colors).map(([key, value]) => `<option value="${key}" ${key === selected ? 'selected' : ''}>${value.label}</option>`).join('');

function showDialog(title, subtitle, body, footer, mode, entity = null) {
  dialogMode = mode;
  dialogEntity = entity;
  editor.innerHTML = `<form id="editor-form">
    <header class="dialog-head"><div><h2 id="dialog-title">${title}</h2>${subtitle ? `<p>${subtitle}</p>` : ''}</div>
      <button type="button" class="icon-btn" data-dialog="close" aria-label="Đóng">${icon('close', 19)}</button></header>
    <div class="dialog-body">${body}<p id="dialog-error" class="form-error" role="alert" hidden></p></div>
    <footer class="dialog-footer">${footer}</footer>
  </form>`;
  if (!editor.open) editor.showModal();
}

const cancelButton = '<button type="button" class="btn" data-dialog="close">Hủy</button>';
const saveButton = (label = 'Lưu thay đổi') => `<button type="submit" class="btn primary">${label}</button>`;
const removeButton = (label) => `<button type="button" class="btn danger remove" data-dialog="remove">${icon('trash', 16)} ${label}</button>`;
const nameField = (label, value, placeholder) => `<label>${label}<input name="name" required maxlength="120" value="${escape(value)}" placeholder="${placeholder}" autofocus></label>`;

function projectEditor(edit = false) {
  const item = edit ? project() : null;
  showDialog(edit ? 'Chỉnh sửa dự án' : 'Tạo dự án', '', `
    ${nameField('Tên dự án', item?.name, 'Ví dụ: Ra mắt sản phẩm mới')}
    <label>Mô tả<textarea name="description" rows="3" maxlength="400" placeholder="Mục tiêu hoặc phạm vi dự án">${escape(item?.description)}</textarea></label>
    <label>Màu dự án<select name="color">${optionsForColors(item?.color ?? 'clay')}</select></label>`,
    `${edit && store.projects.length > 1 ? removeButton('Xóa dự án') : ''}${cancelButton}${saveButton(edit ? undefined : 'Tạo dự án')}`, 'project', item);
}

function phaseEditor(id) {
  const item = project();
  const phase = item.phases.find((entry) => entry.id === id);
  const removable = phase && item.phases.length > 1 && !item.tasks.some((task) => task.phase === phase.id);
  showDialog(phase ? 'Chỉnh sửa giai đoạn' : 'Thêm giai đoạn', '', `
    ${nameField('Tên giai đoạn', phase?.name, 'Ví dụ: Chuẩn bị')}
    <label>Màu trên lịch<select name="color">${optionsForColors(phase?.color ?? Object.keys(colors)[item.phases.length % 4])}</select></label>`,
    `${removable ? removeButton('Xóa giai đoạn') : ''}${cancelButton}${saveButton(phase ? undefined : 'Thêm giai đoạn')}`, 'phase', phase);
}

function taskEditor(id) {
  const item = project();
  const entries = schedule(item);
  const shown = entries.find((entry) => entry.id === id);
  const task = item.tasks.find((entry) => entry.id === id);
  const excluded = new Set(id ? [id] : []);
  if (id) {
    const queue = [id];
    for (const parent of queue) {
      for (const entry of entries) {
        if (entry.dependencies.includes(parent) && !excluded.has(entry.id)) {
          excluded.add(entry.id);
          queue.push(entry.id);
        }
      }
    }
  }
  const candidates = entries.filter((entry) => !excluded.has(entry.id));
  const actual = shown && shown.planned !== shown.start
    ? `<div class="date-note">${icon('link', 15)} Ngày thực tế ${dateLabel(shown)} theo công việc tiền nhiệm.</div>` : '';
  showDialog(task ? 'Chỉnh sửa công việc' : 'Thêm công việc', task ? `Lịch hiện tại · ${dateLabel(shown)}` : '',
    `${nameField('Tên công việc', task?.name, 'Ví dụ: Hoàn thiện bản thiết kế')}
     <div class="form-grid">
       <label>Giai đoạn<select name="phase">${item.phases.map((phase) => `<option value="${escape(phase.id)}" ${task?.phase === phase.id ? 'selected' : ''}>${escape(phase.name)}</option>`).join('')}</select></label>
       <label>Phụ trách<input name="owner" maxlength="80" value="${escape(task?.owner)}" placeholder="Tên người phụ trách"></label>
       <label>Bắt đầu sớm nhất<input type="date" name="start" min="0001-01-01" max="9999-12-31" value="${escape(task?.start ?? isoDate(currentDay))}" required></label>
       <label>Thời lượng (ngày lịch)<input type="number" name="duration" min="1" max="3650" value="${task?.milestone ? 1 : task?.duration ?? 1}" required ${task?.milestone ? 'disabled' : ''}></label>
       <label>Tiến độ (%)<input type="number" name="progress" min="0" max="100" value="${task?.progress ?? 0}" required></label>
       <label class="check-option"><input type="checkbox" name="milestone" ${task?.milestone ? 'checked' : ''}> Là cột mốc</label>
     </div>
     ${actual}
     <fieldset class="dependencies"><legend>${icon('link', 16)} Công việc tiền nhiệm</legend>
       <p>Công việc bắt đầu sớm nhất vào ngày sau khi tất cả công việc tiền nhiệm kết thúc.</p>
       ${candidates.length ? `<div class="dependency-options">${candidates.map((entry) => `
         <label><input type="checkbox" name="dependency" value="${escape(entry.id)}" ${task?.dependencies.includes(entry.id) ? 'checked' : ''}><span>${escape(entry.name)}</span><small>${fullDate(entry.end)}</small></label>`).join('')}</div>`
         : '<span class="no-dependencies">Chưa có công việc phù hợp để liên kết.</span>'}
     </fieldset>`,
    `${task ? removeButton('Xóa công việc') : ''}${cancelButton}${saveButton(task ? undefined : 'Thêm công việc')}`, 'task', task);
}

function pdfDialog() {
  const item = project();
  showDialog('Xuất lịch PDF', 'Xuất biểu đồ Gantt và các liên kết phụ thuộc của toàn bộ dự án.',
    `<label>Tên dự án<input value="${escape(item.name)}" readonly></label>
     <div class="form-grid">
       <label>Khổ giấy<select name="paper"><option value="A4">A4 ngang</option><option value="A3">A3 ngang</option></select></label>
       <label>Ngôn ngữ PDF<select name="language"><option value="vi">Tiếng Việt</option><option value="en">English</option></select></label>
     </div>
     <label>Khách hàng<input name="client" maxlength="120" placeholder="Tên khách hàng" autofocus></label>
     <div class="form-grid">
       <label>Người lập lịch<input name="author" maxlength="120" placeholder="Họ và tên"></label>
       <label>Công ty của người lập lịch<input name="company" maxlength="120" placeholder="Tên công ty"></label>
     </div>
     <div class="logo-field">
       <label class="logo-picker">
         <input type="file" name="logo" accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp" aria-label="Logo công ty" aria-describedby="logo-formats">
         <span class="logo-thumbnail" aria-hidden="true">${icon('upload', 18)}<img alt="" hidden></span>
         <span class="logo-copy"><strong>Logo công ty</strong><span id="logo-formats">PNG, JPG hoặc WebP · Tối đa 10 MB</span></span>
         <span class="btn compact">Chọn ảnh</span>
       </label>
       <button type="button" class="btn compact" data-dialog="remove-logo" hidden>Bỏ logo</button>
     </div>`, `${cancelButton}<button type="submit" class="btn primary">${icon('download', 16)} Tải PDF</button>`, 'pdf', item);
}

function updateLogo(input) {
  const photo = editor.querySelector('.logo-thumbnail img');
  const prompt = editor.querySelector('.logo-thumbnail svg');
  const remove = editor.querySelector('[data-dialog="remove-logo"]');
  const status = editor.querySelector('#logo-formats');
  const file = input.files[0];
  if (photo.hasAttribute('src')) URL.revokeObjectURL(photo.src);
  photo.removeAttribute('src');
  photo.hidden = true;
  prompt.removeAttribute('hidden');
  remove.hidden = !file;
  status.textContent = file?.name ?? 'PNG, JPG hoặc WebP · Tối đa 10 MB';
  input.setCustomValidity('');
  editor.querySelector('#dialog-error').hidden = true;
  if (!file) return;

  function invalid(message) {
    input.setCustomValidity(message);
    currentFormError(message);
  }
  if (!/\.(png|jpe?g|webp)$/i.test(file.name) && !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    invalid('Hãy chọn logo định dạng PNG, JPG hoặc WebP.');
    return;
  }
  if (file.size === 0 || file.size > 10 * 1024 * 1024) {
    invalid('Hãy chọn ảnh có dung lượng lớn hơn 0 và tối đa 10 MB.');
    return;
  }
  const url = URL.createObjectURL(file);
  photo.onload = () => {
    if (photo.src !== url || !editor.open) return;
    photo.hidden = false;
    prompt.setAttribute('hidden', '');
  };
  photo.onerror = () => {
    if (photo.src === url && editor.open) invalid('Không mở được ảnh logo. Hãy chọn tệp khác.');
  };
  photo.src = url;
}

async function exportPdf(formElement, form) {
  const button = formElement.querySelector('[type="submit"]');
  if (button.disabled) return;
  const item = dialogEntity;
  const details = {
    paper: form.get('paper'),
    language: form.get('language'),
    client: String(form.get('client')).trim(),
    author: String(form.get('author')).trim(),
    company: String(form.get('company')).trim(),
  };
  const logo = form.get('logo');
  const active = () => editor.open && editor.contains(formElement);
  button.disabled = true;
  button.textContent = 'Đang tạo PDF…';
  const fields = formElement.querySelectorAll('input, select');
  fields.forEach((field) => { field.disabled = true; });
  const remove = formElement.querySelector('[data-dialog="remove-logo"]');
  remove.disabled = true;
  formElement.querySelector('#dialog-error').hidden = true;
  try {
    const { makeSchedulePdf } = await import('./pdf-export.js');
    const bytes = await makeSchedulePdf(item, details, logo);
    if (!active()) return;
    download(bytes, 'pdf', 'application/pdf');
    editor.close();
    notify('Đã tạo tệp PDF.');
  } catch (error) {
    if (!active()) return;
    currentFormError('Không tạo được PDF. ' + (error.message.startsWith('Không') ? error.message : 'Hãy thử lại.'));
    button.disabled = false;
    button.innerHTML = `${icon('download', 16)} Tải PDF`;
    fields.forEach((field) => { field.disabled = false; });
    remove.disabled = false;
  }
}

function helpDialog() {
  showDialog('Hướng dẫn dùng Mốc', '',
    `<div class="help-content">
      <p><strong>Lập kế hoạch.</strong> Tạo dự án, thêm giai đoạn rồi thêm công việc. Công việc có thể được gán người phụ trách và phần trăm hoàn thành.</p>
      <p><strong>Xem lịch.</strong> Bấm vào tên hoặc thanh trên Gantt để chỉnh sửa. Kéo thanh để đổi ngày bắt đầu sớm nhất.</p>
      <p><strong>Liên kết công việc.</strong> Chọn công việc tiền nhiệm trong biểu mẫu. Mốc tính ngày theo lịch, gồm cả thứ Bảy và Chủ nhật. Cột mốc có thời lượng 0 ngày.</p>
      <p><strong>Xuất PDF.</strong> Vào Xuất dữ liệu để tải biểu đồ Gantt và các liên kết phụ thuộc. Chọn A3 hoặc A4 ngang, tiếng Việt hoặc tiếng Anh và điền thông tin in trên bản lịch.</p>
      <p><strong>Sao lưu.</strong> Các dự án lưu trong trình duyệt. Dùng Xuất dữ liệu để tải bản sao lưu JSON, nhập lại vào Mốc hoặc xuất lịch CSV để mở trong Excel.</p>
    </div>`, '<button type="button" class="btn primary" data-dialog="close">Đóng</button>', 'help');
}

function currentFormError(message) {
  const target = editor.querySelector('#dialog-error');
  target.textContent = message;
  target.hidden = false;
}

function afterChange(message, nextRange = null) {
  if (nextRange !== null && (nextRange < rangeStart || nextRange >= rangeStart + zooms[zoom].days)) {
    rangeStart = monday(nextRange);
  }
  editor.close();
  render({ preserveScroll: true });
  if (savedLocally) notify(message);
}

function submitEditor(event) {
  event.preventDefault();
  const form = new FormData(event.target);
  if (dialogMode === 'pdf') {
    exportPdf(event.target, form);
    return;
  }
  const name = String(form.get('name') ?? '').trim();
  if (dialogMode === 'confirm') {
    removeEntity();
    return;
  }
  if (!name) {
    currentFormError('Hãy nhập tên.');
    return;
  }
  const item = project();
  const existing = dialogEntity;
  try {
    if (dialogMode === 'project') {
      const description = String(form.get('description')).trim();
      const color = form.get('color');
      if (existing) {
        setProject({ ...item, name, description, color });
      } else {
        const next = emptyProject(name, description, color);
        store.projects = [...store.projects, next];
        selectProject(next.id);
      }
    } else if (dialogMode === 'phase') {
      const phase = { id: existing?.id ?? newId(), name, color: form.get('color') };
      const phases = existing ? item.phases.map((entry) => entry.id === existing.id ? phase : entry) : [...item.phases, phase];
      setProject({ ...item, phases });
      folded.delete(phase.id);
    } else if (dialogMode === 'task') {
      const milestone = form.has('milestone');
      const task = {
        id: existing?.id ?? newId(), name, milestone, phase: form.get('phase'),
        start: form.get('start'), owner: String(form.get('owner')).trim(),
        duration: milestone ? 0 : Number(form.get('duration')), progress: Number(form.get('progress')),
        dependencies: form.getAll('dependency'),
      };
      const tasks = existing ? item.tasks.map((entry) => entry.id === existing.id ? task : entry) : [...item.tasks, task];
      const next = { ...item, tasks };
      const actual = schedule(next).find((entry) => entry.id === task.id);
      setProject(next);
      folded.delete(task.phase);
      if (!existing) {
        filter = 'all';
        query = '';
      }
      afterChange(existing ? 'Đã cập nhật công việc.' : 'Đã thêm công việc.', actual.start);
      return;
    } else {
      return;
    }
    afterChange(existing ? 'Đã lưu thay đổi.' : 'Đã thêm thành công.');
  } catch (error) {
    currentFormError(error.message);
  }
}

function confirmRemoval() {
  const entity = dialogEntity;
  const mode = dialogMode;
  const label = { project: 'dự án', phase: 'giai đoạn', task: 'công việc' }[mode];
  const message = mode === 'project' ? 'Toàn bộ kế hoạch của dự án sẽ bị xóa.'
    : mode === 'task' ? 'Các liên kết tiền nhiệm đến công việc này sẽ được gỡ khỏi lịch.' : 'Giai đoạn này đang trống.';
  showDialog(`Xóa ${label}?`, '', `<p class="confirmation-copy"><strong>${escape(entity.name)}</strong><br>${message}</p>`,
    `${cancelButton}<button type="submit" class="btn danger-primary">Xóa ${label}</button>`, 'confirm', { mode, entity });
}

function removeEntity() {
  const { mode, entity } = dialogEntity;
  const item = project();
  if (mode === 'project') {
    store.projects = store.projects.filter((entry) => entry.id !== entity.id);
    selectProject(store.projects[0].id);
  } else if (mode === 'phase') {
    setProject({ ...item, phases: item.phases.filter((entry) => entry.id !== entity.id) });
    folded.delete(entity.id);
  } else {
    const tasks = item.tasks.filter((entry) => entry.id !== entity.id).map((entry) => ({
      ...entry, dependencies: entry.dependencies.filter((id) => id !== entity.id),
    }));
    setProject({ ...item, tasks });
  }
  afterChange('Đã xóa.');
}

function download(content, extension, contentType) {
  const filename = normalize(project().name).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'du-an';
  const url = URL.createObjectURL(new Blob([content], { type: contentType }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${filename}.${extension}`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

app.addEventListener('click', (event) => {
  const trigger = event.target.closest('[data-action]');
  if (!trigger) {
    if (menu && !event.target.closest('.menu-anchor')) {
      menu = '';
      render({ preserveScroll: true });
    }
    return;
  }
  const { action, id, mode } = trigger.dataset;
  if (action === 'edit-task' && suppressBarClick) return;
  if (action === 'menu') {
    menu = menu === trigger.dataset.menu ? '' : trigger.dataset.menu;
    render({ preserveScroll: true });
    app.querySelector(`[data-menu="${trigger.dataset.menu}"]`)?.focus({ preventScroll: true });
    return;
  }
  menu = '';
  const openMenu = app.querySelector('.popover');
  if (openMenu) {
    openMenu.previousElementSibling.setAttribute('aria-expanded', 'false');
    openMenu.remove();
  }
  if (action === 'new-task' || action === 'edit-task') return taskEditor(id);
  if (action === 'new-phase' || action === 'edit-phase') return phaseEditor(id);
  if (action === 'new-project' || action === 'edit-project') return projectEditor(action === 'edit-project');
  if (action === 'export-pdf') return pdfDialog();
  if (action === 'help') return helpDialog();
  if (action === 'project') selectProject(id);
  if (action === 'view') {
    view = mode;
    mobileNav = false;
  }
  if (action === 'mobile-nav') mobileNav = !mobileNav;
  if (action === 'filter') filter = mode;
  if (action === 'clear-filter') {
    query = '';
    filter = 'all';
  }
  if (action === 'range') rangeStart += Number(trigger.dataset.step) * zooms[zoom].step;
  if (action === 'today') rangeStart = zoom === 'day' ? monday(currentDay) : defaultRange();
  if (action === 'fold') {
    if (folded.has(id)) folded.delete(id);
    else folded.add(id);
  }
  if (action === 'export-csv') download(makeCsv(project()), 'csv', 'text/csv;charset=utf-8');
  if (action === 'export-json') download(JSON.stringify({ version: 1, project: project() }, null, 2), 'json', 'application/json;charset=utf-8');
  if (action === 'import') backupInput.click();
  render({ preserveScroll: !['project', 'view', 'today', 'range'].includes(action) });
  if (action === 'today') {
    const frame = app.querySelector('.board-scroll');
    const timeline = frame?.querySelector('.timeline');
    if (!timeline) return;
    const visible = frame.clientWidth - frame.querySelector('.task-table').offsetWidth;
    const todayOffset = (currentDay - rangeStart + .5) / zooms[zoom].days * timeline.offsetWidth;
    frame.scrollLeft = Math.max(0, todayOffset - visible / 2);
  }
});

app.addEventListener('input', (event) => {
  if (event.target.id !== 'search') return;
  query = event.target.value;
  const item = project();
  app.querySelector('#board-body').innerHTML = boardBody(item, schedule(item));
});

app.addEventListener('change', (event) => {
  if (event.target.id !== 'zoom') return;
  zoom = event.target.value;
  render();
});

app.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && (menu || mobileNav)) {
    const previousMenu = menu;
    menu = '';
    mobileNav = false;
    render({ preserveScroll: true });
    app.querySelector(previousMenu ? `[data-menu="${previousMenu}"]` : '.mobile-menu')?.focus();
  }
});

editor.addEventListener('submit', submitEditor);
editor.addEventListener('click', (event) => {
  if (event.target === editor || event.target.closest('[data-dialog="close"]')) editor.close();
  if (event.target.closest('[data-dialog="remove"]')) confirmRemoval();
  if (event.target.closest('[data-dialog="remove-logo"]')) {
    const input = editor.querySelector('[name="logo"]');
    input.value = '';
    updateLogo(input);
  }
});
editor.addEventListener('change', (event) => {
  if (event.target.name === 'milestone') editor.querySelector('[name="duration"]').disabled = event.target.checked;
  if (event.target.name === 'logo') updateLogo(event.target);
});
editor.addEventListener('close', () => {
  const photo = editor.querySelector('.logo-thumbnail img[src]');
  if (!editor.open && photo) {
    URL.revokeObjectURL(photo.src);
    photo.removeAttribute('src');
  }
});

backupInput.addEventListener('change', async () => {
  const file = backupInput.files[0];
  backupInput.value = '';
  if (!file) return;
  try {
    const imported = readBackup(await file.text());
    store.projects = [...store.projects, imported];
    selectProject(imported.id);
    render();
    if (savedLocally) notify('Đã nhập dự án từ bản sao lưu.');
  } catch (error) {
    notify(error instanceof SyntaxError ? 'Tệp không đúng định dạng JSON.' : error.message, 'error');
  }
});

app.addEventListener('pointerdown', (event) => {
  const bar = event.target.closest('[data-draggable]');
  if (!bar || event.button !== 0 || event.pointerType === 'touch') return;
  const timelineWidth = bar.closest('.timeline').getBoundingClientRect().width;
  const scale = timelineWidth / zooms[zoom].days;
  const origin = event.clientX;
  let offset = 0;
  let moved = false;
  function move(pointer) {
    const distance = pointer.clientX - origin;
    if (Math.abs(distance) < 6 && !moved) return;
    moved = true;
    offset = Math.round(distance / scale);
    bar.classList.add('dragging');
    bar.style.transform = `translateX(${offset * scale}px)`;
  }
  function finish(pointer) {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', finish);
    window.removeEventListener('pointercancel', finish);
    bar.classList.remove('dragging');
    bar.style.transform = '';
    if (!moved) return;
    suppressBarClick = true;
    setTimeout(() => { suppressBarClick = false; }, 0);
    if (!offset || pointer.type === 'pointercancel') return;
    const item = project();
    const oldTask = schedule(item).find((task) => task.id === bar.dataset.id);
    const requested = oldTask.start + offset;
    const tasks = item.tasks.map((task) => task.id === oldTask.id ? { ...task, start: isoDate(requested) } : task);
    const next = { ...item, tasks };
    const actual = schedule(next).find((entry) => entry.id === oldTask.id);
    setProject(next);
    if (actual.start < rangeStart || actual.start >= rangeStart + zooms[zoom].days) rangeStart = monday(actual.start);
    render({ preserveScroll: true });
    if (savedLocally) notify(actual.start > requested ? 'Ngày bắt đầu được giữ theo công việc tiền nhiệm.' : 'Đã cập nhật lịch và các công việc phụ thuộc.');
  }
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', finish);
  window.addEventListener('pointercancel', finish);
});

const initialBounds = dateBounds(schedule(project()));
if (initialBounds) rangeStart = monday(initialBounds.start);
persist();
render();
