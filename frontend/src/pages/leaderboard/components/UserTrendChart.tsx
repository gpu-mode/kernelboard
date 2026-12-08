import { useEffect, useState, type HTMLAttributes, type Key, type ReactNode } from "react";
import ReactECharts from "echarts-for-react/lib/core";
import * as echarts from "echarts/core";
import type { ECElementEvent } from "echarts";
import { LineChart } from "echarts/charts";
import {
  DataZoomComponent, GridComponent, LegendComponent, TitleComponent,
  ToolboxComponent, TooltipComponent,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import {
  Box,
  Typography,
  TextField,
  FormControlLabel,
  Switch,
  Stack,
  Autocomplete,
  Chip,
  CircularProgress,
  Button,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Radio,
  RadioGroup,
} from "@mui/material";
import {
  fetchUserTrend,
  fetchCustomTrend,
  fetchFastestTrend,
  searchUsers,
  type UserSearchResult,
} from "../../../api/api";
import { isExpired } from "../../../lib/date/utils";
import { compareGpuTypes } from "../../../lib/utils/gpu";
import { formatMicrosecondsNum } from "../../../lib/utils/ranking";
import { elementAt } from "../../../lib/utils/array";
import { useThemeStore } from "../../../lib/store/themeStore";
import { useSubmissionSidebarActions } from "./SubmissionSidebarContext";
import {
  NO_ZOOM,
  applyZoomEvent,
  buildSeries,
  gpuWithMostUsers,
  linesForGpu,
  parseCustomTrend,
  parseFastestTrend,
  parseUserTrend,
  submissionNavigation,
  type DisplayMode,
  type GpuTrends,
  type LegendSelection,
  type TrendLine,
  type Zoom,
} from "./trendSeries";
import { buildTrendChartOption, parseDataZoomEvent } from "./trendSeriesChart";

// Register only the chart features used here instead of the full ECharts bundle.
echarts.use([
  LineChart, DataZoomComponent, GridComponent, LegendComponent,
  TitleComponent, ToolboxComponent, TooltipComponent, CanvasRenderer,
]);

type TrendOption =
  | { kind: "user"; userId: string; label: string }
  | { kind: "custom"; model: string; label: string };

function optionKey(option: TrendOption): string {
  switch (option.kind) {
    case "user":
      return `user:${option.userId}`;
    case "custom":
      return `custom:${option.model}`;
  }
}

type UserTrendResult =
  | { status: "error"; message: string }
  | { status: "loaded"; trends: GpuTrends };

// The result answers one `selected` array (by identity). A different selection means the
// answer for the current one is still in flight.
type UserTrendAnswer = { request: TrendOption[]; result: UserTrendResult };

type AxisInputs = { xStart: string; xEnd: string; yMin: string; yMax: string };

type ChartView = {
  mode: DisplayMode;
  clip: boolean;
  zoom: Zoom;
  legend: LegendSelection;
  // Axis fields the user has typed into since the last zoom; the rest show the zoom.
  drafts: Partial<AxisInputs>;
};

const INITIAL_VIEW: ChartView = { mode: "best", clip: false, zoom: NO_ZOOM, legend: {}, drafts: {} };

function zoomInputs(zoom: Zoom): AxisInputs {
  const day = (time: number | null) => (time === null ? "" : new Date(time).toISOString().slice(0, 10));
  const micros = (score: number | null) => (score === null ? "" : formatMicrosecondsNum(score).toString());
  return { xStart: day(zoom.x.start), xEnd: day(zoom.x.end), yMin: micros(zoom.y.start), yMax: micros(zoom.y.end) };
}

function parseDateInput(text: string): number | null {
  const time = text === "" ? NaN : new Date(text).getTime();
  return Number.isNaN(time) ? null : time;
}

function parseMicrosInput(text: string): number | null {
  const score = parseFloat(text) / 1_000_000;
  return Number.isNaN(score) ? null : score;
}

// Apply pins each end the user entered a valid value for; the others stay where they are.
function applyAxisInputs(zoom: Zoom, inputs: AxisInputs): Zoom {
  return {
    x: { start: parseDateInput(inputs.xStart) ?? zoom.x.start, end: parseDateInput(inputs.xEnd) ?? zoom.x.end },
    y: { start: parseMicrosInput(inputs.yMin) ?? zoom.y.start, end: parseMicrosInput(inputs.yMax) ?? zoom.y.end },
  };
}

interface UserTrendChartProps {
  leaderboardId: string;
  // Seeds the initial selection. The parent keys this component by leaderboard.
  defaultUsers?: Array<{ userId: string; username: string }> | null;
  defaultGpuType?: string | null;
  rankings?: Partial<Record<string, Array<{ user_id: string; user_name: string }>>> | null;
  deadline?: string | null;
}

export default function UserTrendChart({ leaderboardId, defaultUsers, defaultGpuType, rankings, deadline }: UserTrendChartProps) {
  // Code viewing is allowed for closed contests (mirrors RankingLists logic).
  // Backend enforces BLOCKED_CODE_LEADERBOARD_LIST for blocked contests.
  const isCodeViewingAllowed = deadline != null && deadline !== "" && isExpired(deadline);
  const { openSubmission } = useSubmissionSidebarActions();
  const isDark = useThemeStore((state) => state.resolvedMode) === "dark";

  const [selected, setSelected] = useState<TrendOption[]>(() =>
    (defaultUsers ?? []).map((user) => ({ kind: "user", userId: user.userId, label: user.username })),
  );
  const [selectedGpu, setSelectedGpu] = useState<string | null>(defaultGpuType ?? null);
  const [userTrend, setUserTrend] = useState<UserTrendAnswer | null>(null);
  const [customTrends, setCustomTrends] = useState<GpuTrends | null>(null);
  const [fastestTrends, setFastestTrends] = useState<GpuTrends | null>(null);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState<{ results: UserSearchResult[]; loading: boolean }>({ results: [], loading: false });
  const [view, setView] = useState<ChartView>(INITIAL_VIEW);

  useEffect(() => {
    let live = true;
    void fetchCustomTrend(leaderboardId).then(
      (response) => { if (live) setCustomTrends(parseCustomTrend(response)); },
      (err: unknown) => { console.error("Failed to load custom trend data:", err); },
    );
    void fetchFastestTrend(leaderboardId).then(
      (response) => { if (live) setFastestTrends(parseFastestTrend(response)); },
      (err: unknown) => { console.error("Failed to load fastest trend data:", err); },
    );
    return () => { live = false; };
  }, [leaderboardId]);

  useEffect(() => {
    const userIds: string[] = [];
    for (const option of selected) {
      if (option.kind === "user") userIds.push(option.userId);
    }
    if (userIds.length === 0) return;
    let live = true;
    void fetchUserTrend(leaderboardId, userIds).then(
      (response) => {
        if (!live) return;
        const trends = parseUserTrend(response);
        setUserTrend({ request: selected, result: { status: "loaded", trends } });
        // Keep the chosen GPU if these users have data on it, else the one covering the most users.
        const gpuTypes = trends.map((entry) => entry.gpuType).sort(compareGpuTypes);
        setSelectedGpu((current) =>
          current !== null && gpuTypes.includes(current) ? current : gpuWithMostUsers(trends, gpuTypes) ?? current,
        );
      },
      (err: unknown) => {
        if (!live) return;
        const message = err instanceof Error ? err.message : "Failed to load data";
        setUserTrend({ request: selected, result: { status: "error", message } });
      },
    );
    return () => { live = false; };
  }, [leaderboardId, selected]);

  useEffect(() => {
    let live = true;
    const timeout = setTimeout(() => {
      setSearch((current) => ({ ...current, loading: true }));
      void searchUsers(leaderboardId, searchInput).then(
        (response) => { if (live) setSearch({ results: response.users, loading: false }); },
        (err: unknown) => {
          console.error("Failed to search users:", err);
          if (live) setSearch((current) => ({ ...current, loading: false }));
        },
      );
    }, 300);
    return () => {
      live = false;
      clearTimeout(timeout);
    };
  }, [leaderboardId, searchInput]);

  // ---- Derived state ----
  const hasUserSelection = selected.some((option) => option.kind === "user");
  const hasCustomSelection = selected.some((option) => option.kind === "custom");
  const userResult: UserTrendResult | { status: "idle" } | { status: "loading" } = !hasUserSelection
    ? { status: "idle" }
    : userTrend === null || userTrend.request !== selected
      ? { status: "loading" }
      : userTrend.result;
  const userTrends = userResult.status === "loaded" ? userResult.trends : null;

  const gpuTypes: string[] = [];
  for (const trends of [userTrends, customTrends, fastestTrends]) {
    for (const entry of trends ?? []) {
      if (!gpuTypes.includes(entry.gpuType)) gpuTypes.push(entry.gpuType);
    }
  }
  gpuTypes.sort(compareGpuTypes);
  const gpu = selectedGpu !== null && gpuTypes.includes(selectedGpu) ? selectedGpu : elementAt(gpuTypes, 0) ?? null;

  const userLines = linesForGpu(userTrends, gpu);
  const customLines = linesForGpu(customTrends, gpu);
  const lines: TrendLine[] = [...userLines];
  for (const option of selected) {
    if (option.kind !== "custom") continue;
    const line = customLines.find((l) => l.source.kind === "custom" && l.source.model === option.model);
    if (line !== undefined) lines.push(line);
  }
  lines.push(...linesForGpu(fastestTrends, gpu));
  const series = buildSeries(lines, view.mode);

  const options: TrendOption[] = search.results.map((user) => ({ kind: "user", userId: user.user_id, label: user.username }));
  for (const line of customLines) {
    if (line.source.kind === "custom") options.push({ kind: "custom", model: line.source.model, label: line.name });
  }
  options.sort((a, b) => a.label.localeCompare(b.label));

  const topRankings = gpu === null ? undefined : rankings?.[gpu];
  const loadTopFive = () => {
    const top: TrendOption[] = [];
    for (const entry of (topRankings ?? []).slice(0, 5)) {
      if (entry.user_id !== "" && entry.user_name !== "") {
        top.push({ kind: "user", userId: entry.user_id, label: entry.user_name });
      }
    }
    if (top.length > 0) setSelected(top);
  };

  const shownInputs = { ...zoomInputs(view.zoom), ...view.drafts };
  const setDraft = (field: keyof AxisInputs, value: string) =>
    setView((v) => ({ ...v, drafts: { ...v.drafts, [field]: value } }));

  let message: ReactNode = null;
  if (selected.length === 0 && fastestTrends === null) {
    message = <Typography color="text.secondary">Select users to view their performance trends</Typography>;
  } else if (userResult.status === "loading") {
    message = <CircularProgress />;
  } else if (userResult.status === "error") {
    message = <Typography color="error">{userResult.message}</Typography>;
  } else if (!hasCustomSelection && fastestTrends === null && (userTrends === null || userTrends.length === 0)) {
    message = <Typography color="text.secondary">No data available for selected users</Typography>;
  } else if (!hasCustomSelection && fastestTrends === null && userLines.length === 0) {
    message = <Typography color="text.secondary">No {gpu} data available for selected users</Typography>;
  }

  // Event handlers close over this render's `series`, which is what ECharts is showing: a
  // click's indices and a zoom's percents refer to it. echarts-for-react rebinds handlers
  // with off/on when their identity changes (no re-init), so no memoization is needed.
  const chartEvents = {
    datazoom: (event: unknown) => {
      const items = parseDataZoomEvent(event);
      setView((v) => ({ ...v, zoom: applyZoomEvent(v.zoom, items, series, v.legend, v.clip), drafts: {} }));
    },
    // ECharts boundary: its documented legendselectchanged payload.
    legendselectchanged: (event: { selected: LegendSelection }) => {
      setView((v) => ({ ...v, legend: event.selected }));
    },
    restore: () => {
      setView((v) => ({ ...v, zoom: NO_ZOOM, legend: {}, drafts: {} }));
    },
    ...(isCodeViewingAllowed && {
      // ECharts boundary: its documented click payload.
      click: (event: ECElementEvent) => {
        if (event.componentType !== "series" || event.seriesIndex === undefined) return;
        const clicked = elementAt(series, event.seriesIndex);
        if (clicked === undefined) return;
        const navigation = submissionNavigation(clicked, event.dataIndex);
        if (navigation === null) return;
        openSubmission(navigation.submission, navigation.navItems, navigation.index, leaderboardId);
      },
    }),
  };

  return (
    <Box>
      <Box sx={{ mb: 2, display: "flex", gap: 2, alignItems: "flex-start" }}>
        <Autocomplete
          multiple
          openOnFocus
          filterSelectedOptions
          options={options}
          value={selected}
          onChange={(_event, value) => setSelected(value)}
          inputValue={searchInput}
          onInputChange={(_event, value) => setSearchInput(value)}
          getOptionLabel={(option) => option.label}
          getOptionKey={optionKey}
          isOptionEqualToValue={(option, value) => optionKey(option) === optionKey(value)}
          loading={search.loading}
          renderInput={(params) => (
            <TextField
              id={params.id}
              disabled={params.disabled}
              fullWidth={params.fullWidth}
              label="Contestant Search"
              placeholder="Type to search for contestants"
              size="small"
              slotProps={{
                inputLabel: params.InputLabelProps,
                htmlInput: params.inputProps,
                input: {
                  ...params.InputProps,
                  endAdornment: (
                    <>
                      {search.loading ? <CircularProgress color="inherit" size={20} /> : null}
                      {params.InputProps.endAdornment}
                    </>
                  ),
                },
              }}
            />
          )}
          renderTags={(value, getTagProps) =>
            value.map((option, index) => {
              const { key, ...tagProps } = getTagProps({ index });
              return <Chip key={key} label={option.label} size="small" {...tagProps} />;
            })
          }
          // MUI types the option's `key` as any; it's a React key (from getOptionKey).
          renderOption={({ key, ...props }: HTMLAttributes<HTMLLIElement> & { key: Key }, option) => (
            <li key={key} {...props}>
              <Typography variant="body2">{option.label}</Typography>
            </li>
          )}
          noOptionsText="No contestants found"
          slotProps={{ listbox: { style: { maxHeight: 300 } } }}
          sx={{ minWidth: 350, flexGrow: 1, maxWidth: 500 }}
        />
        {gpu !== null && (
          <FormControl size="small" sx={{ minWidth: 120 }}>
            <InputLabel>GPU Type</InputLabel>
            <Select value={gpu} label="GPU Type" onChange={(e) => setSelectedGpu(e.target.value)}>
              {gpuTypes.map((gpuType) => (
                <MenuItem key={gpuType} value={gpuType}>
                  {gpuType}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        )}
        {rankings != null && gpu !== null && (
          <Button
            variant="outlined"
            size="small"
            onClick={loadTopFive}
            disabled={userResult.status === "loading"}
            sx={{ height: 40 }}
          >
            {userResult.status === "loading" ? "Loading..." : " Load Top 5 "}
          </Button>
        )}
        <RadioGroup
          value={view.mode}
          onChange={(e) => {
            const mode = e.target.value;
            switch (mode) {
              case "best":
              case "all":
                setView((v) => ({ ...v, mode }));
                break;
              default:
                break;
            }
          }}
          sx={{ ml: 1 }}
        >
          <FormControlLabel
            value="best"
            control={<Radio size="small" sx={{ p: 0.5 }} />}
            label="Best Over Time"
            slotProps={{ typography: { variant: "body2" } }}
          />
          <FormControlLabel
            value="all"
            control={<Radio size="small" sx={{ p: 0.5 }} />}
            label="Raw Submissions"
            slotProps={{ typography: { variant: "body2" } }}
          />
        </RadioGroup>
        <Box sx={{ display: "flex", flexDirection: "column", ml: 1 }}>
          <FormControlLabel
            control={
              <Switch
                checked={view.clip}
                onChange={(e) => {
                  const clip = e.target.checked;
                  setView((v) => ({ ...v, clip }));
                }}
                size="small"
              />
            }
            label="Clip offscreen"
            slotProps={{ typography: { variant: "body2" } }}
          />
        </Box>
      </Box>
      {message !== null || gpu === null ? (
        <Box display="flex" justifyContent="center" alignItems="center" minHeight={400}>
          {message}
        </Box>
      ) : (
        <>
          <ReactECharts
            echarts={echarts}
            option={buildTrendChartOption(series, {
              gpuType: gpu,
              zoom: view.zoom,
              legend: view.legend,
              clip: view.clip,
              isDark,
            })}
            style={{ height: 500 }}
            // Series are replaced, not merged by index: otherwise removing a line (or
            // switching to a GPU with fewer lines) leaves the old line drawn.
            replaceMerge={["series"]}
            onEvents={chartEvents}
          />
          <Stack direction="row" spacing={2} sx={{ mt: 2, alignItems: "center", flexWrap: "wrap" }}>
            <Typography variant="body2" color="text.secondary">
              X-Axis (Date):
            </Typography>
            <TextField
              label="Start"
              type="date"
              size="small"
              value={shownInputs.xStart}
              onChange={(e) => setDraft("xStart", e.target.value)}
              slotProps={{ inputLabel: { shrink: true } }}
              sx={{ width: 150 }}
            />
            <TextField
              label="End"
              type="date"
              size="small"
              value={shownInputs.xEnd}
              onChange={(e) => setDraft("xEnd", e.target.value)}
              slotProps={{ inputLabel: { shrink: true } }}
              sx={{ width: 150 }}
            />
            <Typography variant="body2" color="text.secondary" sx={{ ml: 2 }}>
              Y-Axis (μs):
            </Typography>
            <TextField
              label="Min"
              type="number"
              size="small"
              value={shownInputs.yMin}
              onChange={(e) => setDraft("yMin", e.target.value)}
              sx={{ width: 120 }}
            />
            <TextField
              label="Max"
              type="number"
              size="small"
              value={shownInputs.yMax}
              onChange={(e) => setDraft("yMax", e.target.value)}
              sx={{ width: 120 }}
            />
            <Button
              variant="contained"
              size="small"
              onClick={() => setView((v) => ({ ...v, zoom: applyAxisInputs(v.zoom, { ...zoomInputs(v.zoom), ...v.drafts }), drafts: {} }))}
              sx={{ height: 40 }}
            >
              Apply
            </Button>
          </Stack>
        </>
      )}
    </Box>
  );
}
