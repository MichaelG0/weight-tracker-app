import { Pipe, PipeTransform } from '@angular/core';
import { WeightPart } from '../models/domain/weight-part.model';
import { WeightUnit } from '../models/domain/weight-unit.model';
import { formatWeight } from '../utils/unit-conversion.util';

@Pipe({
  name: 'formatWeightParts',
})
export class FormatWeightPartsPipe implements PipeTransform {
  transform(value: number | null | undefined, unit: WeightUnit = 'kg', toFixedOffset: number = 0): WeightPart[] {
    if (value == null) return [];
    return formatWeight(value, unit, toFixedOffset).parts;
  }
}
