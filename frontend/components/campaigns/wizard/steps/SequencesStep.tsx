'use client';

import { useState } from 'react';
import { Plus, Trash2, GripVertical } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { SpintaxEditor } from '@/components/campaigns/SpintaxEditor';

export interface SequenceVariantData {
  id?: string;
  label: 'A' | 'B' | 'C';
  weight: number;
  subject: string;
  body: string;
}

export interface SequenceStepData {
  id?: string;
  stepNumber: number;
  delayDays: number;
  delayHours: number;
  variants: SequenceVariantData[];
}

interface SequencesStepProps {
  sequences: SequenceStepData[];
  onChange: (sequences: SequenceStepData[]) => void;
}

export function SequencesStep({ sequences, onChange }: SequencesStepProps) {
  const [selectedStep, setSelectedStep] = useState(0);
  const [selectedVariant, setSelectedVariant] = useState<'A' | 'B' | 'C'>('A');

  const currentSequence = sequences[selectedStep];
  const currentVariant = currentSequence?.variants.find((v) => v.label === selectedVariant);

  const addSequence = () => {
    const newSequence: SequenceStepData = {
      stepNumber: sequences.length + 1,
      delayDays: sequences.length === 0 ? 0 : 3,
      delayHours: 0,
      variants: [{ label: 'A', weight: 100, subject: '', body: '' }],
    };
    onChange([...sequences, newSequence]);
    setSelectedStep(sequences.length);
    setSelectedVariant('A');
  };

  const removeSequence = (index: number) => {
    if (sequences.length <= 1) return;
    const updated = sequences
      .filter((_, i) => i !== index)
      .map((seq, i) => ({ ...seq, stepNumber: i + 1 }));
    onChange(updated);
    if (selectedStep >= updated.length) {
      setSelectedStep(Math.max(0, updated.length - 1));
    }
  };

  const updateSequence = (index: number, updates: Partial<SequenceStepData>) => {
    const updated = sequences.map((seq, i) => (i === index ? { ...seq, ...updates } : seq));
    onChange(updated);
  };

  const addVariant = () => {
    const seq = currentSequence;
    if (!seq || seq.variants.length >= 3) return;

    const labels: ('A' | 'B' | 'C')[] = ['A', 'B', 'C'];
    const usedLabels = seq.variants.map((v) => v.label);
    const nextLabel = labels.find((l) => !usedLabels.includes(l)) || 'A';

    const totalWeight = seq.variants.reduce((sum, v) => sum + v.weight, 0);
    const newWeight = Math.floor(100 / (seq.variants.length + 1));
    const adjustedVariants = seq.variants.map((v) => ({
      ...v,
      weight: Math.floor((v.weight / totalWeight) * (100 - newWeight)),
    }));

    updateSequence(selectedStep, {
      variants: [...adjustedVariants, { label: nextLabel, weight: newWeight, subject: '', body: '' }],
    });
    setSelectedVariant(nextLabel);
  };

  const removeVariant = (label: 'A' | 'B' | 'C') => {
    const seq = currentSequence;
    if (!seq || seq.variants.length <= 1) return;

    const remaining = seq.variants.filter((v) => v.label !== label);
    const totalWeight = remaining.reduce((sum, v) => sum + v.weight, 0);
    const adjustedVariants = remaining.map((v) => ({
      ...v,
      weight: Math.round((v.weight / totalWeight) * 100),
    }));

    updateSequence(selectedStep, { variants: adjustedVariants });
    if (selectedVariant === label) {
      setSelectedVariant(adjustedVariants[0]?.label || 'A');
    }
  };

  const updateVariant = (label: 'A' | 'B' | 'C', updates: Partial<SequenceVariantData>) => {
    const seq = currentSequence;
    if (!seq) return;

    const updatedVariants = seq.variants.map((v) =>
      v.label === label ? { ...v, ...updates } : v
    );
    updateSequence(selectedStep, { variants: updatedVariants });
  };

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-6 text-center">
        <h2 className="text-2xl font-bold">Email Sequences</h2>
        <p className="mt-1 text-muted-foreground">
          Create your email sequence with multiple steps and A/B variants
        </p>
      </div>

      <div className="flex gap-6">
        {/* Left Sidebar - Sequence Steps */}
        <div className="w-64 shrink-0 space-y-2">
          {sequences.map((seq, index) => (
            <div
              key={index}
              className={cn(
                'group relative cursor-pointer rounded-lg border p-3 transition-colors',
                selectedStep === index
                  ? 'border-primary bg-primary/5'
                  : 'hover:border-muted-foreground/50'
              )}
              onClick={() => {
                setSelectedStep(index);
                setSelectedVariant(seq.variants[0]?.label || 'A');
              }}
            >
              <div className="flex items-start gap-2">
                <GripVertical className="h-5 w-5 text-muted-foreground opacity-0 group-hover:opacity-100" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                      {seq.stepNumber}
                    </span>
                    <span className="font-medium">
                      {index === 0 ? 'Initial Email' : `Follow-up ${index}`}
                    </span>
                  </div>
                  {index > 0 && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Wait {seq.delayDays}d {seq.delayHours}h
                    </p>
                  )}
                  <p className="mt-1 truncate text-xs text-muted-foreground">
                    {seq.variants[0]?.subject || 'No subject'}
                  </p>
                </div>
              </div>
              {seq.variants.length > 1 && (
                <div className="mt-2 flex gap-1">
                  {seq.variants.map((v) => (
                    <span
                      key={v.label}
                      className="rounded bg-muted px-1.5 py-0.5 text-xs font-medium"
                    >
                      {v.label}
                    </span>
                  ))}
                </div>
              )}
              {sequences.length > 1 && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    removeSequence(index);
                  }}
                  className="absolute right-2 top-2 rounded p-1 text-muted-foreground opacity-0 hover:bg-destructive/10 hover:text-destructive group-hover:opacity-100"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          ))}

          <Button variant="outline" className="w-full" onClick={addSequence}>
            <Plus className="mr-2 h-4 w-4" />
            Add Step
          </Button>
        </div>

        {/* Right Panel - Email Editor */}
        <div className="flex-1 rounded-lg border bg-white p-6">
          {currentSequence && (
            <>
              {/* Delay Settings */}
              {selectedStep > 0 && (
                <div className="mb-6 flex items-center gap-4 rounded-lg border bg-muted/50 p-3">
                  <span className="text-sm font-medium text-muted-foreground">Wait</span>
                  <Input
                    type="number"
                    min={0}
                    value={currentSequence.delayDays}
                    onChange={(e) =>
                      updateSequence(selectedStep, {
                        delayDays: parseInt(e.target.value) || 0,
                      })
                    }
                    className="w-20"
                  />
                  <span className="text-sm text-muted-foreground">days</span>
                  <Input
                    type="number"
                    min={0}
                    max={23}
                    value={currentSequence.delayHours}
                    onChange={(e) =>
                      updateSequence(selectedStep, {
                        delayHours: parseInt(e.target.value) || 0,
                      })
                    }
                    className="w-20"
                  />
                  <span className="text-sm text-muted-foreground">hours before sending</span>
                </div>
              )}

              {/* Variant Tabs */}
              <div className="mb-4 flex items-center justify-between">
                <div className="flex items-center gap-1 rounded-lg bg-muted p-1">
                  {currentSequence.variants.map((v) => (
                    <button
                      key={v.label}
                      onClick={() => setSelectedVariant(v.label)}
                      className={cn(
                        'flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
                        selectedVariant === v.label
                          ? 'bg-white text-foreground shadow-sm'
                          : 'text-muted-foreground hover:text-foreground'
                      )}
                    >
                      <span>Variant {v.label}</span>
                      <span className="text-xs opacity-60">{v.weight}%</span>
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  {currentSequence.variants.length < 3 && (
                    <Button variant="ghost" size="sm" onClick={addVariant}>
                      <Plus className="mr-1 h-4 w-4" />
                      Add Variant
                    </Button>
                  )}
                  {currentSequence.variants.length > 1 && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => removeVariant(selectedVariant)}
                      className="text-destructive hover:text-destructive"
                    >
                      <Trash2 className="mr-1 h-4 w-4" />
                      Remove
                    </Button>
                  )}
                </div>
              </div>

              {/* Variant Weight */}
              {currentSequence.variants.length > 1 && currentVariant && (
                <div className="mb-4 flex items-center gap-3">
                  <label className="text-sm font-medium">Weight:</label>
                  <Input
                    type="number"
                    min={0}
                    max={100}
                    value={currentVariant.weight}
                    onChange={(e) =>
                      updateVariant(selectedVariant, {
                        weight: parseInt(e.target.value) || 0,
                      })
                    }
                    className="w-20"
                  />
                  <span className="text-sm text-muted-foreground">
                    % of leads receive this variant
                  </span>
                </div>
              )}

              {/* Subject Line */}
              {currentVariant && (
                <div className="space-y-4">
                  <div>
                    <label className="mb-2 block text-sm font-medium">Subject Line</label>
                    <Input
                      value={currentVariant.subject}
                      onChange={(e) => updateVariant(selectedVariant, { subject: e.target.value })}
                      placeholder="Enter email subject..."
                    />
                  </div>

                  {/* Email Body */}
                  <SpintaxEditor
                    label="Email Body"
                    value={currentVariant.body}
                    onChange={(body) => updateVariant(selectedVariant, { body })}
                    placeholder="Write your email content..."
                    rows={12}
                  />
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function getDefaultSequences(): SequenceStepData[] {
  return [
    {
      stepNumber: 1,
      delayDays: 0,
      delayHours: 0,
      variants: [{ label: 'A', weight: 100, subject: '', body: '' }],
    },
  ];
}
