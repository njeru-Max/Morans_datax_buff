 'use client'

import { useMemo, useState } from 'react'
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { getDataXWorkspace } from '@/lib/data/data-x'

type MetricRecord = Awaited<ReturnType<typeof getDataXWorkspace>>['metricRecords'][number]

function uniqueValues(values: string[]) {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b))
}

function periodLabel(value: string) {
  const date = value.slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : value
}

export function DataXVisualization({ records }: { records: MetricRecord[] }) {
  const validRecords = useMemo(
    () =>
      records.filter((record) => {
        const value = Number(record.metricValue)
        return Number.isFinite(value)
      }),
    [records],
  )

  const metrics = useMemo(
    () => uniqueValues(validRecords.map((record) => record.metricKey)),
    [validRecords],
  )

  const [selectedMetric, setSelectedMetric] = useState('')
  const [selectedProgramme, setSelectedProgramme] = useState('')
  const [selectedCohort, setSelectedCohort] = useState('')

  const metric = metrics.includes(selectedMetric) ? selectedMetric : (metrics[0] ?? '')

  const programmes = useMemo(
    () =>
      uniqueValues(
        validRecords
          .filter((record) => record.metricKey === metric)
          .map((record) => record.programme),
      ),
    [validRecords, metric],
  )

  const programme = programmes.includes(selectedProgramme)
    ? selectedProgramme
    : (programmes[0] ?? '')

  const cohorts = useMemo(
    () =>
      uniqueValues(
        validRecords
          .filter(
            (record) =>
              record.metricKey === metric && record.programme === programme,
          )
          .map((record) => record.cohortLabel),
      ),
    [validRecords, metric, programme],
  )

  const cohort = cohorts.includes(selectedCohort)
    ? selectedCohort
    : (cohorts[0] ?? '')

  const chartData = useMemo(
    () =>
      validRecords
        .filter(
          (record) =>
            record.metricKey === metric &&
            record.programme === programme &&
            record.cohortLabel === cohort,
        )
        .map((record) => ({
          period: periodLabel(String(record.periodStart)),
          periodEnd: periodLabel(String(record.periodEnd)),
          value: Number(record.metricValue),
          definition: record.metricDefinitionVersion,
          id: record.id,
        }))
        .sort((a, b) => a.period.localeCompare(b.period)),
    [validRecords, metric, programme, cohort],
  )

  return (
    <section className="surface-card datax-visualization" aria-labelledby="datax-chart-title">
      <div className="datax-visualization-heading">
        <div>
          <p className="section-eyebrow">VALIDATED DATA</p>
          <h2 id="datax-chart-title">Reporting-period trends</h2>
          <p className="form-note">
            Explore approved aggregate measures by metric, programme and cohort.
          </p>
        </div>
        <span className="role-badge">{chartData.length} data points</span>
      </div>

      {validRecords.length === 0 ? (
        <div className="datax-chart-empty" role="status">
          <p>No validated metrics are available to chart yet.</p>
          <p className="form-note">
            Metrics will appear after an import has been validated or committed
            and its aggregate records are available.
          </p>
        </div>
      ) : (
        <>
          <div className="datax-chart-filters">
            <label className="workflow-field">
              <span>Metric</span>
              <select
                value={metric}
                onChange={(event) => {
                  setSelectedMetric(event.target.value)
                  setSelectedProgramme('')
                  setSelectedCohort('')
                }}
              >
                {metrics.map((item) => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </select>
            </label>

            <label className="workflow-field">
              <span>Programme</span>
              <select
                value={programme}
                onChange={(event) => {
                  setSelectedProgramme(event.target.value)
                  setSelectedCohort('')
                }}
              >
                {programmes.map((item) => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </select>
            </label>

            <label className="workflow-field">
              <span>Cohort</span>
              <select
                value={cohort}
                onChange={(event) => setSelectedCohort(event.target.value)}
              >
                {cohorts.map((item) => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </select>
            </label>
          </div>

          {chartData.length === 0 ? (
            <div className="datax-chart-empty" role="status">
              No reporting periods are available for this selection.
            </div>
          ) : (
            <div className="datax-chart-container">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={chartData}
                  margin={{ top: 12, right: 20, bottom: 8, left: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="period" tick={{ fontSize: 12 }} />
                  <YAxis
                    width={64}
                    tick={{ fontSize: 12 }}
                    domain={['auto', 'auto']}
                  />
                  <Tooltip
                    labelFormatter={(label) => `Period start: ${String(label)}`}
                    formatter={(value) => [String(value), 'Metric value']}
                  />
                  <Line
                    type="monotone"
                    dataKey="value"
                    name="Metric value"
                    stroke="var(--primary)"
                    strokeWidth={2.5}
                    dot={{ r: 4 }}
                    activeDot={{ r: 6 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}

          <p className="form-note">
            Values are shown as recorded; check the metric definition before
            comparing results. Reporting periods use their start dates on the
            horizontal axis.
          </p>
        </>
      )}
    </section>
  )
}