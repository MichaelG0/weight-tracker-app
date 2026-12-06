import { Pipe, PipeTransform } from '@angular/core';
import { WeightUnit } from '../models/domain/weight-unit.model';
import { formatWeight } from '../utils/unit-conversion.util';

@Pipe({
  name: 'formatWeight',
})
export class FormatWeightPipe implements PipeTransform {
  transform(value: number | null | undefined, unit: WeightUnit = 'kg'): string {
    if (value == null) return '';
    return formatWeight(value, unit).text;
  }
}
