'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SpintaxEditor } from './SpintaxEditor';

export interface SequenceVariantInput {
  id?: string;
  label: 'A' | 'B' | 'C';
  weight: number;
  subject: string;
  body: string;
}

export interface SequenceInput {
  id?: string;
  stepNumber: number;
  delayDays: number;
  delayHours: number;
  variants: SequenceVariantInput[];
}

interface SequenceBuilderProps {
  sequences: SequenceInput[];
  onChange: (sequences: SequenceInput[]) => void;
  disabled?: boolean;
}

export function SequenceBuilder({ sequences, onChange, disabled }: SequenceBuilderProps) {
  const [expandedSteps, setExpandedSteps] = useState<number[]>([0]);

  const toggleExpanded = (index: number) => {
    setExpandedSteps((prev) =>
      prev.includes(index) ? prev.filter((i) => i !== index) : [...prev, index]
    );
  };

  const addSequence = () => {
    const newSequence: SequenceInput = {
      stepNumber: sequences.length + 1,
      delayDays: sequences.length === 0 ? 0 : 3,
      delayHours: 0,
      variants: [{ label: 'A', weight: 100, subject: '', body: '' }],
    };
    onChange([...sequences, newSequence]);
    setExpandedSteps((prev) => [...prev, sequences.length]);
  };

  const removeSequence = (index: number) => {
    const updated = sequences.filter((_, i) => i !== index).map((seq, i) => ({
      ...seq,
      stepNumber: i + 1,
    }));
    onChange(updated);
    setExpandedSteps((prev) => prev.filter((i) => i !== index).map((i) => (i > index ? i - 1 : i)));
  };

  const updateSequence = (index: number, updates: Partial<SequenceInput>) => {
    const updated = sequences.map((seq, i) => (i === index ? { ...seq, ...updates } : seq));
    onChange(updated);
  };

  const addVariant = (seqIndex: number) => {
    const seq = sequences[seqIndex];
    if (seq.variants.length >= 3) return;

    const labels: ('A' | 'B' | 'C')[] = ['A', 'B', 'C'];
    const usedLabels = seq.variants.map((v) => v.label);
    const nextLabel = labels.find((l) => !usedLabels.includes(l)) || 'A';

    const totalWeight = seq.variants.reduce((sum, v) => sum + v.weight, 0);
    const newWeight = Math.floor(100 / (seq.variants.length + 1));
    const adjustedVariants = seq.variants.map((v) => ({
      ...v,
      weight: Math.floor((v.weight / totalWeight) * (100 - newWeight)),
    }));

    updateSequence(seqIndex, {
      variants: [...adjustedVariants, { label: nextLabel, weight: newWeight, subject: '', body: '' }],
    });
  };

  const removeVariant = (seqIndex: number, varIndex: number) => {
    const seq = sequences[seqIndex];
    if (seq.variants.length <= 1) return;

    const remaining = seq.variants.filter((_, i) => i !== varIndex);
    const totalWeight = remaining.reduce((sum, v) => sum + v.weight, 0);
    const adjustedVariants = remaining.map((v) => ({
      ...v,
      weight: Math.round((v.weight / totalWeight) * 100),
    }));

    updateSequence(seqIndex, { variants: adjustedVariants });
  };

  const updateVariant = (
    seqIndex: number,
    varIndex: number,
    updates: Partial<SequenceVariantInput>
  ) => {
    const seq = sequences[seqIndex];
    const updatedVariants = seq.variants.map((v, i) =>
      i === varIndex ? { ...v, ...updates } : v
    );
    updateSequence(seqIndex, { variants: updatedVariants });
  };

  return (
    <div className="space-y-4">
      {sequences.map((sequence, seqIndex) => (
        <div key={seqIndex} className="rounded-lg border bg-card shadow-sm">
          {/* Sequence Header */}
          <div
            className="flex cursor-pointer items-center justify-between px-4 py-3"
            onClick={() => toggleExpanded(seqIndex)}
          >
            <div className="flex items-center gap-3">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-muted text-sm font-semibold text-foreground">
                {sequence.stepNumber}
              </span>
              <div>
                <h4 className="font-medium">
                  {seqIndex === 0 ? 'Initial Email' : `Follow-up ${seqIndex}`}
                </h4>
                {seqIndex > 0 && (
                  <p className="text-sm text-muted-foreground">
                    Send after {sequence.delayDays}d {sequence.delayHours}h
                  </p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">
                {sequence.variants.length} variant{sequence.variants.length > 1 ? 's' : ''}
              </span>
              <span className="text-muted-foreground">
                {expandedSteps.includes(seqIndex) ? '▼' : '▶'}
              </span>
            </div>
          </div>

          {/* Sequence Content */}
          {expandedSteps.includes(seqIndex) && (
            <div className="border-t px-4 py-4">
              {/* Delay Settings */}
              {seqIndex > 0 && (
                <div className="mb-4 flex items-center gap-4">
                  <label className="text-sm font-medium text-foreground">Delay:</label>
                  <div className="flex items-center gap-2">
                    <Input
                      type="number"
                      min={0}
                      value={sequence.delayDays}
                      onChange={(e) =>
                        updateSequence(seqIndex, { delayDays: parseInt(e.target.value) || 0 })
                      }
                      className="w-20"
                      disabled={disabled}
                    />
                    <span className="text-sm text-muted-foreground">days</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Input
                      type="number"
                      min={0}
                      max={23}
                      value={sequence.delayHours}
                      onChange={(e) =>
                        updateSequence(seqIndex, { delayHours: parseInt(e.target.value) || 0 })
                      }
                      className="w-20"
                      disabled={disabled}
                    />
                    <span className="text-sm text-muted-foreground">hours</span>
                  </div>
                </div>
              )}

              {/* Variants */}
              <div className="space-y-4">
                {sequence.variants.map((variant, varIndex) => (
                  <div key={varIndex} className="rounded-md border bg-muted/50 p-4">
                    <div className="mb-3 flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <span className="flex h-6 w-6 items-center justify-center rounded bg-muted text-xs font-semibold">
                          {variant.label}
                        </span>
                        <div className="flex items-center gap-2">
                          <label className="text-sm text-muted-foreground">Weight:</label>
                          <Input
                            type="number"
                            min={0}
                            max={100}
                            value={variant.weight}
                            onChange={(e) =>
                              updateVariant(seqIndex, varIndex, {
                                weight: parseInt(e.target.value) || 0,
                              })
                            }
                            className="w-20"
                            disabled={disabled}
                          />
                          <span className="text-sm text-muted-foreground">%</span>
                        </div>
                      </div>
                      {sequence.variants.length > 1 && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => removeVariant(seqIndex, varIndex)}
                          disabled={disabled}
                          className="text-red-600 hover:text-red-700"
                        >
                          Remove
                        </Button>
                      )}
                    </div>

                    <div className="space-y-3">
                      <div>
                        <label className="mb-1 block text-sm font-medium text-foreground">
                          Subject Line
                        </label>
                        <Input
                          value={variant.subject}
                          onChange={(e) =>
                            updateVariant(seqIndex, varIndex, { subject: e.target.value })
                          }
                          placeholder="Enter subject line with spintax..."
                          disabled={disabled}
                        />
                      </div>
                      <SpintaxEditor
                        label="Email Body"
                        value={variant.body}
                        onChange={(body) => updateVariant(seqIndex, varIndex, { body })}
                        placeholder="Write your email content..."
                        rows={6}
                      />
                    </div>
                  </div>
                ))}

                {sequence.variants.length < 3 && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => addVariant(seqIndex)}
                    disabled={disabled}
                  >
                    + Add Variant
                  </Button>
                )}
              </div>

              {/* Remove Sequence */}
              <div className="mt-4 border-t pt-4">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => removeSequence(seqIndex)}
                  disabled={disabled || sequences.length <= 1}
                  className="text-red-600 hover:text-red-700"
                >
                  Remove Step
                </Button>
              </div>
            </div>
          )}
        </div>
      ))}

      {/* Add Sequence Button */}
      <Button variant="outline" onClick={addSequence} disabled={disabled}>
        + Add Follow-up Step
      </Button>
    </div>
  );
}
