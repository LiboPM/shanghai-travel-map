// 景点密集时按优先级在屏幕上贪心摆放：与已摆放的完整标记靠得太近的景点降级为小圆点。
// order 为按优先级排好的景点 id（pois.json 中越靠前越重要），keep 为始终完整显示的景点（当前选中）。
// obstacles 为必须让开的屏幕矩形 [x0, y0, x1, y1]（如 3D 立体字），标记的图钉部分（坐标上方约 60px）与之重叠时也降级为圆点。
export function declutter(order, project, { keep = null, minDx = 30, minDy = 32, obstacles = [] } = {}) {
  const placed = [];
  const dots = new Set();
  const list = keep ? [keep, ...order.filter((id) => id !== keep)] : order;
  const blocked = (pt) => obstacles.some(([x0, y0, x1, y1]) => pt.x + 15 > x0 && pt.x - 15 < x1 && pt.y > y0 && pt.y - 60 < y1);
  for (const id of list) {
    const pt = project(id);
    if (!pt) continue;
    if (id !== keep && (blocked(pt) || placed.some((q) => Math.abs(q.x - pt.x) < minDx && Math.abs(q.y - pt.y) < minDy))) dots.add(id);
    else placed.push(pt);
  }
  return dots;
}

// 地图移动过程中最多每 interval 毫秒重新计算一次，停下后再算一次
export function throttled(fn, interval = 180) {
  let last = 0;
  let timer = 0;
  return () => {
    const now = performance.now();
    clearTimeout(timer);
    if (now - last >= interval) {
      last = now;
      fn();
    } else timer = setTimeout(() => {
      last = performance.now();
      fn();
    }, interval);
  };
}
