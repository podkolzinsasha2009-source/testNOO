const canvas = document.querySelector('#stars');
const drawing = canvas.getContext('2d');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let width, height, stars, animation;

function paint(time) {
  drawing.clearRect(0, 0, width, height);
  for (const { x, y, size, phase, speed } of stars) {
    const px = (x * width + time * speed) % width;
    const py = (y * height + time * speed * .23) % height;
    const alpha = .20 + .37 * ((Math.sin(phase + time * .0012) + 1) / 2);
    drawing.fillStyle = `rgba(218,239,183,${alpha})`;
    drawing.beginPath();
    drawing.arc(px, py, size, 0, Math.PI * 2);
    drawing.fill();
    if (size > 1.22) drawing.fillRect(px - 2.5, py - .35, 5, .7);
  }
}

function frame(time) {
  paint(time);
  animation = requestAnimationFrame(frame);
}

function resize() {
  width = innerWidth;
  height = innerHeight;
  const density = Math.min(devicePixelRatio || 1, 2);
  canvas.width = width * density;
  canvas.height = height * density;
  drawing.setTransform(density, 0, 0, density, 0, 0);
  stars = Array.from({ length: Math.min(115, Math.round(width / 7)) }, () => ({
    x: Math.random(), y: Math.random(), phase: Math.random() * Math.PI * 2,
    size: .4 + Math.pow(Math.random(), 3) * .93, speed: .0018 + Math.random() * .004,
  }));
  cancelAnimationFrame(animation);
  if (reduced.matches || document.hidden) paint(0);
  else animation = requestAnimationFrame(frame);
}

if (drawing) {
  resize();
  addEventListener('resize', resize);
  reduced.addEventListener('change', resize);
  document.addEventListener('visibilitychange', resize);
}
