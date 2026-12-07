import { PDFDocument, PageSizes, rgb } from './vendor/pdf-lib.esm.min.js';
import './vendor/fontkit.umd.min.js';
import { dependencyRoute } from './gantt.js';
import { calendarDate, colors, dateBounds, fullDate, monday, schedule, shortDate, today } from './schedule.js';

const MARGIN = 32;
const TABLE_HEADER = 37;
const DATE_COLUMN_WIDTH = 62;
const DURATION_COLUMN_WIDTH = 55;
const MILESTONE_RADIUS = 6;
const TIMELINE_GUTTER = MILESTONE_RADIUS + 4;

const labels = {
  vi: {
    report: 'LỊCH TRÌNH DỰ ÁN', documentTitle: 'Lịch trình dự án', client: 'Khách hàng',
    author: 'Người lập lịch', company: 'Công ty', dates: 'Thời gian', empty: 'Chưa có lịch',
    task: 'Công việc', start: 'Bắt đầu', finish: 'Kết thúc', duration: 'Thời lượng', progress: 'Tiến độ',
    gantt: 'Biểu đồ Gantt', done: 'Hoàn thành',
    active: 'Đang thực hiện', todo: 'Chưa bắt đầu', milestone: 'Cột mốc', today: 'Hôm nay',
    link: 'Phụ thuộc', continued: 'Liên kết sang trang', from: 'Từ', exported: 'Ngày xuất', page: 'Trang',
  },
  en: {
    report: 'PROJECT SCHEDULE', documentTitle: 'Project schedule', client: 'Client',
    author: 'Scheduled by', company: 'Company', dates: 'Schedule dates', empty: 'No tasks scheduled',
    task: 'Task', start: 'Start', finish: 'Finish', duration: 'Duration', progress: 'Progress',
    gantt: 'Gantt chart', done: 'Completed',
    active: 'In progress', todo: 'Not started', milestone: 'Milestone', today: 'Today',
    link: 'Dependency', continued: 'Cross-page dependency', from: 'From', exported: 'Exported', page: 'Page',
  },
};

function color(hex) {
  const value = Number.parseInt(hex.slice(1), 16);
  return rgb((value >> 16) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255);
}

const INK = color('#262b24');
const MUTED = color('#596458');
const RULE = color('#e4e6de');
const GRID = color('#eceee7');
const WASH = color('#f8f9f5');
const PHASE = color('#f3f5ef');
const WEEKEND = color('#f5f7f2');
const TODAY = color('#bc6548');
const TODAY_FILL = color('#f6e7de');
const GREEN = color('#709585');
const ORANGE = color('#be7455');
const BLUE = color('#dbe5f1');
const BLUE_EDGE = color('#b3c4dc');
const MILESTONE = color('#b56d50');
const ARROW = color('#898a80');

function wrap(text, font, size, width) {
  const lines = [];
  let line = '';
  for (const word of text.normalize('NFC').trim().split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= width) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = '';
    for (const character of word) {
      if (line && font.widthOfTextAtSize(line + character, size) > width) {
        lines.push(line);
        line = '';
      }
      line += character;
    }
  }
  return [...lines, line];
}

function pen(page, fonts) {
  const height = page.getHeight();
  return {
    text(text, x, top, { size = 9, bold = false, fill = INK, align = 'left' } = {}) {
      const value = text.normalize('NFC');
      const font = bold ? fonts.bold : fonts.regular;
      const width = align === 'left' ? 0 : font.widthOfTextAtSize(value, size);
      const offset = align === 'center' ? width / 2 : width;
      page.drawText(value, { x: x - offset, y: height - top - size * .83, size, font, color: fill });
    },
    box(x, top, width, boxHeight, fill, borderColor) {
      page.drawRectangle({
        x, y: height - top - boxHeight, width, height: boxHeight, color: fill,
        borderColor, borderWidth: borderColor ? .55 : 0,
      });
    },
    line(x1, top1, x2, top2, thickness = .55, fill = RULE, dashArray) {
      page.drawLine({
        start: { x: x1, y: height - top1 }, end: { x: x2, y: height - top2 },
        thickness, color: fill, dashArray,
      });
    },
    diamond(x, top, radius, fill, edge) {
      page.drawSvgPath(`M0 -${radius} L${radius} 0 L0 ${radius} L-${radius} 0 Z`, {
        x, y: height - top, color: fill, borderColor: edge, borderWidth: edge ? 1 : 0,
      });
    },
    arrowTip(x, top, fill) {
      page.drawSvgPath('M0 0 L-3.8 -2.1 L-3.8 2.1 Z', { x, y: height - top, color: fill });
    },
    image(image, x, top, width, imageHeight) {
      page.drawImage(image, { x, y: height - top - imageHeight, width, height: imageHeight });
    },
  };
}

async function assetBytes(name) {
  const response = await fetch(new URL(`./assets/${name}`, import.meta.url));
  if (!response.ok) throw new Error('Không tải được phông chữ cho PDF.');
  return response.arrayBuffer();
}

async function embedLogo(pdf, file) {
  if (!file?.size) return null;
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('Không đọc được logo. Hãy chọn ảnh PNG, JPG hoặc WebP khác.');
  });
  try {
    const scale = Math.min(1, 900 / bitmap.width, 500 / bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const png = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!png) throw new Error('Không thể chèn ảnh logo.');
    return await pdf.embedPng(await png.arrayBuffer());
  } finally {
    bitmap.close();
  }
}

function makeLayout(paper, language, fonts) {
  const [height, width] = paper === 'A3' ? PageSizes.A3 : PageSizes.A4;
  const right = width - MARGIN;
  const body = right - MARGIN;
  const taskWidth = Math.round(body * .21);
  const nameX = MARGIN + 29;
  const startX = nameX + taskWidth;
  const finishX = startX + DATE_COLUMN_WIDTH;
  const durationX = finishX + DATE_COLUMN_WIDTH;
  const progressX = durationX + DURATION_COLUMN_WIDTH;
  const ganttX = progressX + 68;
  const englishFull = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const englishShort = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' });
  const english = language === 'en';
  const date = english ? (day) => englishFull.format(calendarDate(day)) : fullDate;
  const short = english ? (day) => englishShort.format(calendarDate(day)) : shortDate;
  const formatDuration = english
    ? (days) => `${days} ${days === 1 ? 'day' : 'days'}`
    : (days) => `${days} ngày`;
  const week = english ? short : (day) => {
    const value = calendarDate(day);
    return `${String(value.getUTCDate()).padStart(2, '0')} Thg ${value.getUTCMonth() + 1}`;
  };
  return {
    width, height, right, body, taskWidth, nameX, startX, finishX, durationX, progressX, ganttX, fonts,
    date, short, week, formatDuration, label: english ? labels.en : labels.vi,
  };
}

function dateRange(start, end, format) {
  return start === end ? format(start) : `${format(start)} – ${format(end)}`;
}

function makeHeading(project, details, layout, logo, bounds) {
  const { body, right, label, fonts } = layout;
  const title = wrap(project.name, fonts.bold, 24, logo ? body - 161 : body);
  const dateX = right - 169;
  const client = wrap(details.client || '—', fonts.bold, 10, dateX - MARGIN - 24);
  const infoY = Math.max(logo ? 97 : 87, 58 + title.length * 28);
  const tableTop = infoY + 35 + 12 * (client.length - 1);
  const range = bounds ? dateRange(bounds.start, bounds.end, layout.date) : label.empty;

  return {
    tableTop,
    draw(draw) {
      draw.box(MARGIN, MARGIN + 1, 15, 3, ORANGE);
      draw.text(label.report, MARGIN + 22, MARGIN - 2, { size: 8.5, bold: true, fill: MUTED });
      title.forEach((line, index) => draw.text(line, MARGIN, 47 + index * 28, { size: 24, bold: true }));
      if (logo) {
        const { width, height } = logo.scaleToFit(130, 51);
        draw.image(logo, right - width, MARGIN + (51 - height) / 2, width, height);
      }
      draw.text(label.client, MARGIN, infoY, { size: 8, fill: MUTED });
      client.forEach((line, index) => draw.text(line, MARGIN, infoY + 12 + index * 12, { size: 10, bold: true }));
      draw.text(label.dates, dateX, infoY, { size: 8, fill: MUTED });
      draw.text(range, dateX, infoY + 12, { size: 9, bold: true });
    },
  };
}

function makeFooter(details, layout, exportedOn) {
  const { body, right, height, label, fonts } = layout;
  const colWidth = (body - 143) * .5;
  const fields = [
    { name: label.author, value: details.author, x: MARGIN },
    { name: label.company, value: details.company, x: MARGIN + colWidth },
  ].map((field) => ({ ...field, lines: wrap(field.value || '—', fonts.bold, 9, colWidth - 15) }));
  const top = height - MARGIN - 29 - (Math.max(...fields.map((field) => field.lines.length)) - 1) * 11;
  return {
    tableLimit: top - 26,
    draw(draw, page, total) {
      draw.line(MARGIN, top, right, top);
      for (const field of fields) {
        draw.text(field.name, field.x, top + 8, { size: 8, fill: MUTED });
        field.lines.forEach((line, index) => draw.text(line, field.x, top + 20 + index * 11, { size: 9, bold: true }));
      }
      draw.text(`${label.exported} ${layout.date(exportedOn)}`, right, top + 8, { size: 8, fill: MUTED, align: 'right' });
      draw.text(`${label.page} ${page}/${total}`, right, top + 20, { size: 8, bold: true, align: 'right' });
    },
  };
}

function reportRows(project, tasks, layout) {
  const { fonts, taskWidth } = layout;
  const groups = new Map(project.phases.map((phase) => [phase.id, []]));
  tasks.forEach((task, index) => {
    const title = wrap(task.name, fonts.bold, 8.5, taskWidth - 29);
    groups.get(task.phase).push({
      task, number: index + 1, title,
      height: 16 + title.length * 10,
    });
  });
  return project.phases.map((phase) => {
    const rows = groups.get(phase.id);
    const title = wrap(phase.name, fonts.bold, 9, taskWidth - 24);
    return {
      phase, rows, title, bounds: dateBounds(rows.map(({ task }) => task)),
      height: Math.max(19, title.length * 11 + 8),
    };
  });
}

function paginate(groups, capacity) {
  const pages = [[]];
  let remaining = capacity;
  function nextPage() {
    pages.push([]);
    remaining = capacity;
  }
  function add(row) {
    pages.at(-1).push(row);
    remaining -= row.height;
  }
  for (const group of groups) {
    if (group.height + (group.rows[0]?.height ?? 0) > remaining && pages.at(-1).length) nextPage();
    add(group);
    for (const row of group.rows) {
      if (row.height > remaining) {
        nextPage();
        add(group);
      }
      add(row);
    }
  }
  return pages;
}

function makeTimeline(bounds, layout, currentDay) {
  const { ganttX, right } = layout;
  if (!bounds) return { ticks: [], weeks: [], daily: false, currentX: null };
  const start = monday(bounds.start);
  const end = monday(bounds.end) + 7;
  const span = end - start;
  const dayWidth = (right - ganttX - 2 * TIMELINE_GUTTER) / span;
  const daily = dayWidth >= 12;
  const step = daily ? 1 : Math.max(7, Math.ceil(43 / dayWidth / 7) * 7);
  const multipleYears = calendarDate(start).getUTCFullYear() !== calendarDate(end - 1).getUTCFullYear();
  const x = (day) => ganttX + TIMELINE_GUTTER + (day - start) * dayWidth;
  const ticks = [];
  const weeks = [];
  for (let day = start; day < end; day += step) {
    const date = calendarDate(day);
    const weekend = daily && [0, 6].includes(date.getUTCDay());
    const left = x(day);
    const width = x(Math.min(end, day + step)) - left;
    const label = daily ? String(date.getUTCDate()).padStart(2, '0') : (multipleYears ? layout.date(day) : layout.short(day));
    const current = currentDay >= day && currentDay < day + step;
    ticks.push({ label, left, width, weekend, current });
    if (daily && date.getUTCDay() === 1) weeks.push({ day, x: left });
  }
  const currentX = currentDay >= start && currentDay < end ? x(currentDay + .5) : null;
  return { ticks, weeks, x, dayWidth, daily, currentX };
}

function positionRows(rows, timeline, bodyTop) {
  const tasks = new Map();
  let top = bodyTop;
  const positioned = rows.map((row) => {
    const y = top + row.height / 2;
    const result = { ...row, top, y };
    top += row.height;
    if (row.task) {
      const { task } = row;
      const inset = Math.min(2.4, timeline.dayWidth * .13);
      const left = timeline.x(task.start) + inset;
      const right = timeline.x(task.end + 1) - inset;
      const center = timeline.x(task.start + .5);
      result.bar = task.milestone
        ? { start: center - MILESTONE_RADIUS, end: center + MILESTONE_RADIUS, center, y }
        : { start: left, end: right, y };
      tasks.set(task.id, result);
    }
    return result;
  });
  return { tasks, positioned, end: top };
}

function drawGrid(draw, layout, timeline, top, bottom) {
  const { label, nameX, startX, finishX, durationX, progressX, ganttX, right, body, fonts } = layout;
  const divider = top + 17;
  const bodyTop = top + TABLE_HEADER;
  draw.box(MARGIN, top, body, TABLE_HEADER, WASH);
  draw.text('#', MARGIN + 11, top + 14, { size: 8, bold: true, fill: MUTED });
  draw.text(label.task, nameX + 3, top + 14, { size: 8.5, bold: true, fill: MUTED });
  const centeredHeading = { size: 8.5, bold: true, fill: MUTED, align: 'center' };
  draw.text(label.start, startX + DATE_COLUMN_WIDTH / 2, top + 14, centeredHeading);
  draw.text(label.finish, finishX + DATE_COLUMN_WIDTH / 2, top + 14, centeredHeading);
  draw.text(label.duration, durationX + DURATION_COLUMN_WIDTH / 2, top + 14, centeredHeading);
  draw.text(label.progress, progressX + 8, top + 14, { size: 8.5, bold: true, fill: MUTED });
  if (!timeline.daily) {
    draw.text(label.gantt, ganttX + 7, top + 5, { size: 8.5, bold: true, fill: MUTED });
  }
  for (const week of timeline.weeks) {
    draw.text(layout.week(week.day), week.x + 6, top + 5, { size: 8, bold: true, fill: MUTED });
    draw.line(week.x, top, week.x, divider);
  }
  for (const tick of timeline.ticks) {
    if (tick.weekend) draw.box(tick.left, divider, tick.width, bottom - divider, WEEKEND);
    if (tick.current) draw.box(tick.left, divider, tick.width, bodyTop - divider, TODAY_FILL);
    const width = fonts.regular.widthOfTextAtSize(tick.label, 7);
    if (tick.width >= width + 4) {
      draw.text(tick.label, tick.left + tick.width / 2, divider + 7, {
        size: 7, align: 'center', bold: tick.current, fill: tick.current ? TODAY : MUTED,
      });
    }
    draw.line(tick.left, divider, tick.left, bottom, .48, GRID);
  }
  for (const x of [startX, finishX, durationX, progressX]) draw.line(x, top, x, bottom, .48, GRID);
  draw.line(ganttX, divider, right, divider);
  draw.line(ganttX, top, ganttX, bottom);
  draw.line(MARGIN, top, right, top);
}

function drawPhase(draw, row, layout, timeline) {
  const { top, y, phase, title, bounds, rows } = row;
  const phaseColor = colors[phase.color] ?? colors.green;
  const ink = color(phaseColor.ink);
  draw.box(MARGIN + 10, top + 7, 5, 5, ink);
  title.forEach((line, index) => draw.text(line, MARGIN + 21, top + 5 + index * 11, { size: 9, bold: true }));
  const lastLine = title.at(-1);
  const countX = MARGIN + 28 + layout.fonts.bold.widthOfTextAtSize(lastLine, 9);
  if (countX < layout.startX - 17) {
    draw.text(String(rows.length), countX, top + 6 + (title.length - 1) * 11, { size: 7, fill: MUTED });
  }
  if (bounds) {
    const left = timeline.x(bounds.start);
    const right = timeline.x(bounds.end + 1);
    draw.box(left, y - 1.5, right - left, 3.5, color(phaseColor.fill));
    draw.line(left, y - 1.5, right, y - 1.5, .8, ink);
    draw.line(left, y - 1.5, left, y + 3, .8, ink);
    draw.line(right, y - 1.5, right, y + 3, .8, ink);
  }
}

function drawTask(draw, row, layout, chart, numbering) {
  const { task, title, y, number, bar } = row;
  const { nameX, startX, finishX, durationX, progressX, taskWidth, fonts, label, date, formatDuration } = layout;
  const iconX = nameX + 1;
  const titleX = nameX + 16;
  const crossPage = task.dependencies.filter((id) => !chart.tasks.has(id)).map((id) => `#${numbering.get(id)}`);
  const titleTop = y - (title.length * 10 + (crossPage.length ? 8 : 0)) / 2 + 1;
  draw.text(String(number), MARGIN + 13, y - 3.6, { size: 8, fill: MUTED, align: 'center' });
  if (task.milestone) {
    draw.diamond(iconX + 4, titleTop + 5, 3.3, color('#fff8f2'), MILESTONE);
  } else {
    draw.box(iconX, titleTop + 1, 8, 8, undefined, MUTED);
    draw.line(iconX + 2, titleTop + 4, iconX + 6, titleTop + 4, .5, MUTED);
    draw.line(iconX + 2, titleTop + 6, iconX + 5, titleTop + 6, .5, MUTED);
  }
  title.forEach((line, index) => draw.text(line, titleX, titleTop + index * 10, { size: 8.5, bold: true }));
  if (crossPage.length) {
    const limit = taskWidth - 25;
    const prefix = `${label.from} `;
    const visible = [];
    for (const id of crossPage) {
      const potential = [...visible, id].join(', ');
      const left = crossPage.length - visible.length - 1;
      const suffix = left ? ` +${left}` : '';
      if (fonts.regular.widthOfTextAtSize(prefix + potential + suffix, 7) > limit) break;
      visible.push(id);
    }
    const remaining = crossPage.length - visible.length;
    const note = prefix + visible.join(', ') + (remaining ? ` +${remaining}` : '');
    draw.text(note, titleX, titleTop + title.length * 10, { size: 7, fill: MUTED });
  }

  const centeredCell = { size: 8, fill: MUTED, align: 'center' };
  draw.text(date(task.start), startX + DATE_COLUMN_WIDTH / 2, y - 3.6, centeredCell);
  draw.text(date(task.end), finishX + DATE_COLUMN_WIDTH / 2, y - 3.6, centeredCell);
  draw.text(formatDuration(task.milestone ? 0 : task.duration), durationX + DURATION_COLUMN_WIDTH / 2, y - 3.6, centeredCell);

  const done = task.progress === 100;
  const progress = done ? GREEN : ORANGE;
  draw.box(progressX + 8, y - 1.2, 26, 2.5, GRID);
  if (task.progress) draw.box(progressX + 8, y - 1.2, 26 * task.progress / 100, 2.5, progress);
  draw.text(`${task.progress}%`, progressX + 59, y - 3.6, {
    size: 8, fill: done ? color('#4c7664') : task.progress ? color('#a05c3f') : MUTED, align: 'right',
  });

  if (task.milestone) {
    draw.diamond(bar.center, y, MILESTONE_RADIUS, done ? ORANGE : color('#fff8f2'), MILESTONE);
    return;
  }
  const width = bar.end - bar.start;
  const base = done ? color('#dcebe4') : task.progress ? color('#f1dbce') : BLUE;
  const edge = done ? color('#a9c7b8') : task.progress ? color('#e1bca9') : BLUE_EDGE;
  draw.box(bar.start, y - 4.5, width, 9, base, edge);
  if (task.progress) draw.box(bar.start, y - 4.5, width * task.progress / 100, 9, progress);
}

function drawArrow(draw, points, dashed = false) {
  const dash = dashed ? [2, 1.5] : undefined;
  const thickness = dashed ? .7 : .8;
  points.slice(1).forEach(([x, y], index) => {
    const [fromX, fromY] = points[index];
    draw.line(fromX, fromY, x, y, thickness, ARROW, dash);
  });
  draw.arrowTip(...points.at(-1), ARROW);
}

function drawDependencies(draw, chart, successors, layout) {
  let hasContinuation = false;
  for (const row of chart.tasks.values()) {
    const { bar, task } = row;
    let incoming = false;
    for (const id of task.dependencies) {
      const source = chart.tasks.get(id);
      if (source) drawArrow(draw, dependencyRoute(source.bar, { start: bar.start - .5, y: bar.y }, 3.2));
      else incoming = true;
    }
    const outgoing = successors.get(task.id)?.some((id) => !chart.tasks.has(id));
    if (incoming || outgoing) hasContinuation = true;
    if (incoming) {
      // Center the marker just above the bar when the task starts at the left edge.
      const fits = bar.start - layout.ganttX > 15;
      const tip = fits ? bar.start - .5 : bar.start + 13;
      const y = fits ? bar.y : bar.y - 7;
      drawArrow(draw, [[tip - 12, y], [tip, y]], true);
    }
    if (outgoing) {
      // Keep the continuation visible when the task finishes at the right edge.
      const fits = layout.right - bar.end > 15;
      const start = fits ? bar.end + .5 : bar.end - 13;
      const y = fits ? bar.y : bar.y + 7;
      drawArrow(draw, [[start, y], [start + 12, y]], true);
    }
  }
  return hasContinuation;
}

function drawTable(draw, top, rows, timeline, layout, successors, numbering) {
  const bodyTop = top + TABLE_HEADER;
  const chart = positionRows(rows, timeline, bodyTop);
  drawGrid(draw, layout, timeline, top, chart.end);
  for (const row of chart.positioned) {
    if (!row.task) draw.box(MARGIN, row.top, layout.body, row.height, PHASE);
    draw.line(MARGIN, row.top, layout.right, row.top, .55, GRID);
  }
  if (timeline.currentX !== null) {
    draw.line(timeline.currentX, bodyTop, timeline.currentX, chart.end, .7, TODAY, [2, 2]);
  }
  const hasContinuation = drawDependencies(draw, chart, successors, layout);
  for (const row of chart.positioned) {
    if (row.task) drawTask(draw, row, layout, chart, numbering);
    else drawPhase(draw, row, layout, timeline);
  }
  draw.line(MARGIN, chart.end, layout.right, chart.end);
  return { bottom: chart.end, hasContinuation };
}

function drawLegend(draw, top, layout, hasContinuation) {
  const { label, fonts } = layout;
  const items = [
    [label.done, 'bar', GREEN], [label.active, 'bar', ORANGE], [label.todo, 'bar', BLUE],
    [label.milestone, 'milestone'], [label.today, 'today'], [label.link, 'arrow'],
  ];
  if (hasContinuation) items.push([label.continued, 'continued']);
  let left = MARGIN;
  for (const [text, kind, fill] of items) {
    if (kind === 'milestone') draw.diamond(left + 4, top + 2.5, 4, color('#fff8f2'), MILESTONE);
    else if (kind === 'today') draw.line(left + 4, top - 1.8, left + 4, top + 6.8, .7, TODAY, [2, 1.5]);
    else if (kind === 'arrow' || kind === 'continued') drawArrow(draw, [[left, top + 2.5], [left + 9, top + 2.5]], kind === 'continued');
    else draw.box(left, top, 8, 5, fill);
    draw.text(text, left + 13, top - 1, { size: 7.5, fill: MUTED });
    left += 24 + fonts.regular.widthOfTextAtSize(text, 7.5);
  }
}

export async function makeSchedulePdf(project, details, logoFile) {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(globalThis.fontkit);
  const [regular, bold, logo] = await Promise.all([
    assetBytes('BeVietnamPro-Regular.ttf').then((bytes) => pdf.embedFont(bytes, { subset: true })),
    assetBytes('BeVietnamPro-Bold.ttf').then((bytes) => pdf.embedFont(bytes, { subset: true })),
    embedLogo(pdf, logoFile),
  ]);
  const layout = makeLayout(details.paper, details.language, { regular, bold });
  pdf.setTitle(`${layout.label.documentTitle} – ${project.name}`);
  pdf.setLanguage(details.language === 'en' ? 'en' : 'vi');
  if (details.author) pdf.setAuthor(details.author);
  const tasks = schedule(project);
  const bounds = dateBounds(tasks);
  const exportedOn = today();
  const timeline = makeTimeline(bounds, layout, exportedOn);
  const heading = makeHeading(project, details, layout, logo, bounds);
  const footer = makeFooter(details, layout, exportedOn);
  const groups = reportRows(project, tasks, layout);
  const pages = paginate(groups, footer.tableLimit - heading.tableTop - TABLE_HEADER);
  const numbering = new Map(tasks.map((task, index) => [task.id, index + 1]));
  const successors = new Map(tasks.map((task) => [task.id, []]));
  for (const task of tasks) {
    for (const predecessor of task.dependencies) successors.get(predecessor).push(task.id);
  }

  pages.forEach((rows, index) => {
    const draw = pen(pdf.addPage([layout.width, layout.height]), layout.fonts);
    heading.draw(draw);
    const table = drawTable(draw, heading.tableTop, rows, timeline, layout, successors, numbering);
    drawLegend(draw, table.bottom + 11, layout, table.hasContinuation);
    footer.draw(draw, index + 1, pages.length);
  });
  return pdf.save();
}
