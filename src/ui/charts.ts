import {
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  LinearScale,
  Tooltip,
} from 'chart.js';
import { MONTH_SHORT_NAMES, formatHourLabel } from '../utils/encoding';

Chart.register(BarController, BarElement, CategoryScale, LinearScale, Tooltip);

export function renderHourlyChart(
  canvas: HTMLCanvasElement,
  hourlyBins: number[],
  peakHour: number
): Chart {
  const labels = Array.from({ length: 24 }, (_, h) =>
    h % 4 === 0 ? formatHourLabel(h).replace(' ', '') : ''
  );

  const bgColors = hourlyBins.map((_, h) =>
    h === peakHour ? '#f472b6' : 'rgba(165, 180, 252, 0.35)'
  );
  const borderColors = hourlyBins.map((_, h) =>
    h === peakHour ? '#fdf2f8' : 'rgba(165, 180, 252, 0.52)'
  );

  return new Chart(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          data: hourlyBins,
          backgroundColor: bgColors,
          borderColor: borderColors,
          borderWidth: 1,
          borderRadius: 5,
          borderSkipped: false,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: {
        duration: 820,
        easing: 'easeOutQuart',
        delay: (ctx) => (ctx.type === 'data' ? ctx.dataIndex * 22 : 0),
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: 'rgba(10, 12, 22, 0.94)',
          titleColor: '#ffffff',
          bodyColor: '#f9a8d4',
          borderColor: 'rgba(255,255,255,0.18)',
          borderWidth: 1,
          callbacks: {
            title: (items) => {
              const idx = items[0]?.dataIndex ?? 0;
              return `${formatHourLabel(idx)} – ${formatHourLabel((idx + 1) % 24)}`;
            },
            label: (item) => `${Number(item.raw).toLocaleString()} messages`,
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          border: { display: false },
          ticks: {
            color: 'rgba(255, 255, 255, 0.68)',
            font: { size: 10, weight: 'bold' },
            maxRotation: 0,
            autoSkip: false,
          },
        },
        y: {
          beginAtZero: true,
          grid: { color: 'rgba(255, 255, 255, 0.07)' },
          border: { display: false },
          ticks: {
            color: 'rgba(255, 255, 255, 0.52)',
            font: { size: 10 },
            maxTicksLimit: 4,
          },
        },
      },
    },
  });
}

export function renderMonthlyChart(
  canvas: HTMLCanvasElement,
  monthlyBins: number[],
  peakMonthIndex: number | null
): Chart {
  const bgColors = monthlyBins.map((_, idx) =>
    idx === peakMonthIndex ? '#34d399' : 'rgba(56, 189, 248, 0.38)'
  );
  const borderColors = monthlyBins.map((_, idx) =>
    idx === peakMonthIndex ? '#ecfdf5' : 'rgba(56, 189, 248, 0.56)'
  );

  return new Chart(canvas, {
    type: 'bar',
    data: {
      labels: MONTH_SHORT_NAMES,
      datasets: [
        {
          data: monthlyBins,
          backgroundColor: bgColors,
          borderColor: borderColors,
          borderWidth: 1,
          borderRadius: 6,
          borderSkipped: false,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: {
        duration: 840,
        easing: 'easeOutQuart',
        delay: (ctx) => (ctx.type === 'data' ? ctx.dataIndex * 38 : 0),
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: 'rgba(10, 12, 22, 0.94)',
          titleColor: '#ffffff',
          bodyColor: '#6ee7b7',
          borderColor: 'rgba(255,255,255,0.18)',
          borderWidth: 1,
          callbacks: {
            label: (item) => `${Number(item.raw).toLocaleString()} messages`,
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          border: { display: false },
          ticks: {
            color: 'rgba(255, 255, 255, 0.72)',
            font: { size: 10, weight: 'bold' },
            maxRotation: 0,
          },
        },
        y: {
          beginAtZero: true,
          grid: { color: 'rgba(255, 255, 255, 0.07)' },
          border: { display: false },
          ticks: {
            color: 'rgba(255, 255, 255, 0.52)',
            font: { size: 10 },
            maxTicksLimit: 4,
          },
        },
      },
    },
  });
}
