import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsInt, Matches, Max, Min } from 'class-validator';

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

export class WorkingHoursDto {
  /** "09:00", India time. */
  @Matches(CLOCK, { message: 'Choose a start time.' })
  startTime!: string;

  @Matches(CLOCK, { message: 'Choose an end time.' })
  endTime!: string;

  /** 0 = Sunday to 6 = Saturday. */
  @IsArray()
  @ArrayMinSize(1, { message: 'Choose at least one working day.' })
  @ArrayMaxSize(7)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  workingDays!: number[];
}
