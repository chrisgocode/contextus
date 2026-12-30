"use client";

import { getDay, getMonth, getYear, parseISO } from "date-fns";
import {
  createContext,
  Fragment,
  type HTMLAttributes,
  type ReactNode,
  useContext,
  useMemo,
} from "react";
import { cn } from "@/lib/utils";

export type Activity = {
  date: string;
  count: number;
  level: number;
};

type Week = Array<Activity | undefined>;

type MonthLabel = {
  weekIndex: number;
  label: string;
};

const MONTH_LABELS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const BLOCK_MARGIN = 4;
const BLOCK_RADIUS = 2;
const BLOCK_SIZE = 12;
const LABEL_MARGIN = 8;
const MAX_LEVEL = 4;

type ContributionGraphContextType = {
  weeks: Week[];
  labelHeight: number;
  totalCount: number;
  year: number;
  width: number;
  height: number;
};

const ContributionGraphContext =
  createContext<ContributionGraphContextType | null>(null);

const useContributionGraph = () => {
  const context = useContext(ContributionGraphContext);

  if (!context) {
    throw new Error(
      "ContributionGraph components must be used within a ContributionGraph",
    );
  }

  return context;
};

const groupByWeeks = (activities: Activity[]): Week[] => {
  if (activities.length === 0) {
    return [];
  }

  // Weeks start on Sunday, so getDay is the number of empty days before the
  // first activity.
  const paddedActivities: Week = [
    ...new Array(getDay(parseISO(activities[0].date))).fill(undefined),
    ...activities,
  ];

  const numberOfWeeks = Math.ceil(paddedActivities.length / 7);

  return new Array(numberOfWeeks)
    .fill(undefined)
    .map((_, weekIndex) =>
      paddedActivities.slice(weekIndex * 7, weekIndex * 7 + 7),
    );
};

const getMonthLabels = (weeks: Week[]): MonthLabel[] => {
  return weeks
    .reduce<MonthLabel[]>((labels, week, weekIndex) => {
      const firstActivity = week.find((activity) => activity !== undefined);

      if (!firstActivity) {
        throw new Error(
          `Unexpected error: Week ${weekIndex + 1} is empty: [${week}].`,
        );
      }

      const month = MONTH_LABELS[getMonth(parseISO(firstActivity.date))];

      const prevLabel = labels.at(-1);

      if (weekIndex === 0 || !prevLabel || prevLabel.label !== month) {
        return labels.concat({ weekIndex, label: month });
      }

      return labels;
    }, [])
    .filter(({ weekIndex }, index, labels) => {
      const minWeeks = 3;

      if (index === 0) {
        return labels[1] && labels[1].weekIndex - weekIndex >= minWeeks;
      }

      if (index === labels.length - 1) {
        return weeks.slice(weekIndex).length >= minWeeks;
      }

      return true;
    });
};

export type ContributionGraphProps = HTMLAttributes<HTMLDivElement> & {
  data: Activity[];
  fontSize?: number;
};

export const ContributionGraph = ({
  data,
  fontSize = 14,
  className,
  ...props
}: ContributionGraphProps) => {
  const weeks = useMemo(() => groupByWeeks(data), [data]);
  const labelHeight = fontSize + LABEL_MARGIN;

  if (data.length === 0) {
    return null;
  }

  const year = getYear(parseISO(data[0].date));

  const totalCount = data.reduce((sum, activity) => sum + activity.count, 0);

  const width = weeks.length * (BLOCK_SIZE + BLOCK_MARGIN) - BLOCK_MARGIN;
  const height = labelHeight + (BLOCK_SIZE + BLOCK_MARGIN) * 7 - BLOCK_MARGIN;

  return (
    <ContributionGraphContext.Provider
      value={{
        weeks,
        labelHeight,
        totalCount,
        year,
        width,
        height,
      }}
    >
      <div
        className={cn("flex w-max max-w-full flex-col gap-2", className)}
        style={{ fontSize }}
        {...props}
      />
    </ContributionGraphContext.Provider>
  );
};

export type ContributionGraphBlockProps = HTMLAttributes<SVGRectElement> & {
  activity: Activity;
  dayIndex: number;
  weekIndex: number;
};

export const ContributionGraphBlock = ({
  activity,
  dayIndex,
  weekIndex,
  className,
  ...props
}: ContributionGraphBlockProps) => {
  const { labelHeight } = useContributionGraph();

  return (
    <rect
      className={cn(
        'data-[level="0"]:fill-muted',
        'data-[level="1"]:fill-muted-foreground/20',
        'data-[level="2"]:fill-muted-foreground/40',
        'data-[level="3"]:fill-muted-foreground/60',
        'data-[level="4"]:fill-muted-foreground/80',
        className,
      )}
      data-count={activity.count}
      data-date={activity.date}
      data-level={activity.level}
      height={BLOCK_SIZE}
      rx={BLOCK_RADIUS}
      ry={BLOCK_RADIUS}
      width={BLOCK_SIZE}
      x={(BLOCK_SIZE + BLOCK_MARGIN) * weekIndex}
      y={labelHeight + (BLOCK_SIZE + BLOCK_MARGIN) * dayIndex}
      {...props}
    />
  );
};

export type ContributionGraphCalendarProps = Omit<
  HTMLAttributes<HTMLDivElement>,
  "children"
> & {
  children: (props: {
    activity: Activity;
    dayIndex: number;
    weekIndex: number;
  }) => ReactNode;
};

export const ContributionGraphCalendar = ({
  className,
  children,
  ...props
}: ContributionGraphCalendarProps) => {
  const { weeks, width, height } = useContributionGraph();

  const monthLabels = useMemo(() => getMonthLabels(weeks), [weeks]);

  return (
    <div
      className={cn("max-w-full overflow-x-auto overflow-y-hidden", className)}
      {...props}
    >
      <svg
        className="block overflow-visible"
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        width={width}
      >
        <title>Activity Graph</title>
        <g className="fill-current">
          {monthLabels.map(({ label, weekIndex }) => (
            <text
              dominantBaseline="hanging"
              key={weekIndex}
              x={(BLOCK_SIZE + BLOCK_MARGIN) * weekIndex}
            >
              {label}
            </text>
          ))}
        </g>
        {weeks.map((week, weekIndex) =>
          week.map((activity, dayIndex) => {
            if (!activity) {
              return null;
            }

            return (
              <Fragment key={`${weekIndex}-${dayIndex}`}>
                {children({ activity, dayIndex, weekIndex })}
              </Fragment>
            );
          }),
        )}
      </svg>
    </div>
  );
};

export type ContributionGraphFooterProps = HTMLAttributes<HTMLDivElement>;

export const ContributionGraphFooter = ({
  className,
  ...props
}: ContributionGraphFooterProps) => (
  <div
    className={cn(
      "flex flex-wrap gap-1 whitespace-nowrap sm:gap-x-4",
      className,
    )}
    {...props}
  />
);

export type ContributionGraphTotalCountProps = {
  children: (props: { totalCount: number; year: number }) => ReactNode;
};

export const ContributionGraphTotalCount = ({
  children,
}: ContributionGraphTotalCountProps) => {
  const { totalCount, year } = useContributionGraph();

  return <>{children({ totalCount, year })}</>;
};

export type ContributionGraphLegendProps = Omit<
  HTMLAttributes<HTMLDivElement>,
  "children"
> & {
  children: (props: { level: number }) => ReactNode;
};

export const ContributionGraphLegend = ({
  className,
  children,
  ...props
}: ContributionGraphLegendProps) => {
  return (
    <div
      className={cn("ml-auto flex items-center gap-[3px]", className)}
      {...props}
    >
      <span className="mr-1 text-muted-foreground">Less</span>
      {new Array(MAX_LEVEL + 1).fill(undefined).map((_, level) => (
        <Fragment key={level}>{children({ level })}</Fragment>
      ))}
      <span className="ml-1 text-muted-foreground">More</span>
    </div>
  );
};
