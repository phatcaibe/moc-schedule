const DAY_MS = 86_400_000;

export const newId = () => crypto.randomUUID();
export const dayNumber = (iso) => Date.parse(iso + 'T00:00:00Z') / DAY_MS;
export const isoDate = (day) => new Date(day * DAY_MS).toISOString().slice(0, 10);
export const calendarDate = (day) => new Date(day * DAY_MS);
export const monday = (day) => day - (calendarDate(day).getUTCDay() + 6) % 7;
export const today = () => dayNumber(new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date()));
export const fullDate = (day) => isoDate(day).split('-').reverse().join('/');
export const shortDate = (day) => fullDate(day).slice(0, 5);

export const colors = {
  green: { label: 'Xanh lá', ink: '#4d7768', fill: '#dcebe4', soft: '#e6f0e9' },
  clay: { label: 'Cam đất', ink: '#b85f3f', fill: '#f4dfd4', soft: '#f8eae1' },
  blue: { label: 'Xanh lam', ink: '#617ca4', fill: '#e0e8f3', soft: '#e9eef7' },
  plum: { label: 'Tím', ink: '#8a6b9a', fill: '#eee3f2', soft: '#f2e9f4' },
};

export function schedule(project) {
  const tasks = new Map(project.tasks.map((task) => [task.id, task]));
  const scheduled = new Map();
  const active = new Set();
  function visit(task) {
    if (scheduled.has(task.id)) return scheduled.get(task.id);
    if (active.has(task.id)) throw new Error('Các công việc phụ thuộc lẫn nhau. Hãy bỏ một liên kết để tiếp tục.');
    active.add(task.id);
    const planned = dayNumber(task.start);
    let start = planned;
    for (const id of task.dependencies) {
      const predecessor = tasks.get(id);
      if (!predecessor) throw new Error('Không tìm thấy công việc tiền nhiệm.');
      start = Math.max(start, visit(predecessor).end + 1);
    }
    const duration = task.milestone ? 0 : task.duration;
    const result = { ...task, planned, start, end: start + Math.max(0, duration - 1) };
    active.delete(task.id);
    scheduled.set(task.id, result);
    return result;
  }
  return project.tasks.map(visit);
}

export function dateBounds(tasks) {
  if (!tasks.length) return null;
  let start = Infinity;
  let end = -Infinity;
  for (const task of tasks) {
    start = Math.min(start, task.start);
    end = Math.max(end, task.end);
  }
  return { start, end };
}

export function projectStats(tasks) {
  const complete = tasks.filter((task) => task.progress === 100).length;
  const milestones = tasks.filter((task) => task.milestone);
  const progress = tasks.length
    ? Math.round(tasks.reduce((total, task) => total + task.progress, 0) / tasks.length)
    : 0;
  return { complete, milestones, progress };
}

export function sampleProject() {
  const start = monday(today()) - 7;
  const task = (id, phase, name, owner, offset, duration, progress, dependencies = []) => ({
    id, phase, name, owner, start: isoDate(start + offset), duration, progress, dependencies,
    milestone: duration === 0,
  });
  return {
    id: 'atlas',
    name: 'Ra mắt website Atlas',
    description: 'Kế hoạch thiết kế, phát triển và ra mắt website mới.',
    color: 'clay',
    phases: [
      { id: 'kickoff', name: 'Khởi động', color: 'green' },
      { id: 'design', name: 'Thiết kế', color: 'clay' },
      { id: 'launch', name: 'Phát triển & ra mắt', color: 'blue' },
    ],
    tasks: [
      task('requirements', 'kickoff', 'Khảo sát yêu cầu', 'Minh Anh', 0, 2, 100),
      task('scope', 'kickoff', 'Xác định phạm vi', 'Hải An', 2, 2, 100, ['requirements']),
      task('approval', 'kickoff', 'Duyệt kế hoạch', '', 4, 0, 100, ['scope']),
      task('wireframe', 'design', 'Thiết kế wireframe', 'Thu Hà', 6, 3, 75, ['approval']),
      task('ui', 'design', 'Thiết kế giao diện', 'Thu Hà', 9, 3, 40, ['wireframe']),
      task('review', 'design', 'Duyệt thiết kế', '', 12, 0, 0, ['ui']),
      task('development', 'launch', 'Phát triển giao diện', 'Đức Long', 13, 3, 0, ['review']),
      task('qa', 'launch', 'Kiểm thử & nghiệm thu', 'Hải An', 16, 2, 0, ['development']),
      task('publish', 'launch', 'Ra mắt website', '', 18, 0, 0, ['qa']),
    ],
  };
}

export function emptyProject(name, description, color) {
  return {
    id: newId(), name, description, color,
    phases: [{ id: newId(), name: 'Giai đoạn 1', color }],
    tasks: [],
  };
}

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = dayNumber(value);
  return Number.isFinite(date) && isoDate(date) === value;
}

export function readBackup(input) {
  const data = JSON.parse(input);
  if (data?.version !== 1 || !data.project) throw new Error('Hãy chọn tệp sao lưu JSON phiên bản 1 do Mốc tạo.');
  const { project } = data;
  const validText = (value, limit) => typeof value === 'string' && value.length <= limit;
  const validName = (value) => validText(value, 120) && value.trim().length > 0;
  const validColor = (color) => typeof color === 'string' && Object.hasOwn(colors, color);
  const validId = (id) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(id);
  if (!validName(project.name) || !validText(project.description, 400) || !validColor(project.color) ||
      !Array.isArray(project.phases) || !project.phases.length || !Array.isArray(project.tasks)) {
    throw new Error('Thông tin dự án trong tệp chưa hợp lệ.');
  }
  const phaseIds = new Set();
  for (const phase of project.phases) {
    if (!phase || !validId(phase.id) || phaseIds.has(phase.id) || !validName(phase.name) || !validColor(phase.color)) {
      throw new Error('Thông tin giai đoạn trong tệp chưa hợp lệ.');
    }
    phaseIds.add(phase.id);
  }
  const taskIds = new Set();
  for (const task of project.tasks) {
    if (!task || !validId(task.id) || taskIds.has(task.id) || !phaseIds.has(task.phase) ||
        !validName(task.name) || !validText(task.owner, 80) || !validDate(task.start) ||
        typeof task.milestone !== 'boolean' || !Number.isInteger(task.duration) ||
        task.duration < (task.milestone ? 0 : 1) || task.duration > 3650 ||
        (task.milestone && task.duration !== 0) || !Number.isInteger(task.progress) ||
        task.progress < 0 || task.progress > 100 || !Array.isArray(task.dependencies) ||
        task.dependencies.some((id) => !validId(id))) {
      throw new Error('Thông tin công việc trong tệp chưa hợp lệ.');
    }
    taskIds.add(task.id);
    task.dependencies = [...new Set(task.dependencies)];
  }
  schedule(project);
  return { ...project, id: newId() };
}

export function makeCsv(project) {
  const rows = [['Công việc', 'Giai đoạn', 'Loại', 'Bắt đầu', 'Kết thúc', 'Số ngày lịch', 'Tiến độ (%)', 'Phụ trách', 'Tiền nhiệm']];
  const byId = new Map(project.tasks.map((task) => [task.id, task.name]));
  const phases = new Map(project.phases.map((phase) => [phase.id, phase.name]));
  for (const task of schedule(project)) {
    rows.push([task.name, phases.get(task.phase), task.milestone ? 'Cột mốc' : 'Công việc',
      fullDate(task.start), fullDate(task.end), task.duration, task.progress, task.owner,
      task.dependencies.map((id) => byId.get(id)).join('; ')]);
  }
  return '\uFEFF' + rows.map((row) => row.map((value) => {
    const text = String(value);
    const safe = /^[\s]*[=+@-]|^[\t\r\n]/.test(text) ? "'" + text : text;
    return '"' + safe.replaceAll('"', '""') + '"';
  }).join(',')).join('\r\n');
}
