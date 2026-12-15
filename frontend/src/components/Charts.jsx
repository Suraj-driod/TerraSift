import React from "react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  ResponsiveContainer,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  CartesianGrid,
  LineChart,
  Line,
} from "recharts";
import { statuses } from "../data";
const colors = {
  open: "#b96b43",
  assigned: "#627ca6",
  in_progress: "#b38a27",
  resolved: "#367559",
};
const counts = (obj) =>
  Object.entries(obj).map(([name, count]) => ({ name, count }));
export default function Charts({ stats }) {
  if (!stats.total)
    return (
      <p className="empty">
        Analytics will appear when the first report is submitted.
      </p>
    );
  const states = counts(stats.byStatus).filter((x) => x.count);
  const categories = counts(stats.byCategory).sort((a, b) => b.count - a.count);
  const days = counts(stats.byDay).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div className="charts">
      <article>
        <h3>Cleanup status</h3>
        <div className="donut">
          <ResponsiveContainer width="100%" height={150}>
            <PieChart>
              <Pie
                data={states}
                dataKey="count"
                nameKey="name"
                innerRadius={45}
                outerRadius={63}
                strokeWidth={3}
                isAnimationActive={false}
              >
                {states.map((x) => (
                  <Cell key={x.name} fill={colors[x.name]} />
                ))}
              </Pie>
              <Tooltip formatter={(v, n) => [v, statuses[n]]} />
            </PieChart>
          </ResponsiveContainer>
          <span>
            {stats.total}
            <small>reports</small>
          </span>
        </div>
        <div className="legend">
          {states.map((x) => (
            <span key={x.name}>
              <i style={{ background: colors[x.name] }} />
              {statuses[x.name]} · {x.count}
            </span>
          ))}
        </div>
      </article>
      <article>
        <h3>Waste categories</h3>
        <ResponsiveContainer
          width="100%"
          height={Math.max(155, categories.length * 38)}
        >
          <BarChart
            data={categories}
            layout="vertical"
            margin={{ left: 2, right: 16 }}
          >
            <XAxis type="number" allowDecimals={false} tickLine={false} />
            <YAxis
              type="category"
              dataKey="name"
              width={98}
              tick={{ fontSize: 11 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip />
            <Bar
              dataKey="count"
              name="Reports"
              fill="#528368"
              barSize={16}
              radius={[0, 3, 3, 0]}
              isAnimationActive={false}
            />
          </BarChart>
        </ResponsiveContainer>
      </article>
      <article>
        <h3>Reports by submission day</h3>
        <p className="chart-unit">Daily count · UTC</p>
        <ResponsiveContainer width="100%" height={150}>
          <LineChart
            data={days}
            margin={{ top: 12, right: 20, left: 0, bottom: 0 }}
          >
            <CartesianGrid vertical={false} stroke="#e2e6dc" />
            <XAxis
              dataKey="name"
              tickFormatter={(v) => v.slice(5)}
              tickLine={false}
            />
            <YAxis
              width={28}
              allowDecimals={false}
              tickLine={false}
              axisLine={false}
            />
            <Tooltip />
            <Line
              dataKey="count"
              name="Reports"
              stroke="#3c7353"
              strokeWidth={2}
              dot={{ r: 4 }}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </article>
    </div>
  );
}
