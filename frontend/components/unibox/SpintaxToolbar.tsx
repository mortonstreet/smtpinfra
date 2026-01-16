'use client';

import { useState } from 'react';
import {
  Braces,
  User,
  Eye,
  EyeOff,
  ChevronDown,
  AlertCircle,
  Check,
  Shuffle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
  DropdownMenuLabel,
} from '@/components/ui/dropdown-menu';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import {
  MERGE_FIELDS,
  SPINTAX_EXAMPLES,
  validateSpintax,
  countVariations,
} from '@/lib/spintax';

interface SpintaxToolbarProps {
  onInsertSpintax: (spintax: string) => void;
  onInsertMergeField: (field: string) => void;
  text: string;
  showPreview: boolean;
  onTogglePreview: () => void;
}

export function SpintaxToolbar({
  onInsertSpintax,
  onInsertMergeField,
  text,
  showPreview,
  onTogglePreview,
}: SpintaxToolbarProps) {
  const [customOptions, setCustomOptions] = useState(['', '']);
  const [customSpintaxOpen, setCustomSpintaxOpen] = useState(false);

  const validation = validateSpintax(text);
  const variations = countVariations(text);

  const handleAddCustomOption = () => {
    setCustomOptions([...customOptions, '']);
  };

  const handleRemoveCustomOption = (index: number) => {
    if (customOptions.length > 2) {
      setCustomOptions(customOptions.filter((_, i) => i !== index));
    }
  };

  const handleCustomOptionChange = (index: number, value: string) => {
    const newOptions = [...customOptions];
    newOptions[index] = value;
    setCustomOptions(newOptions);
  };

  const handleInsertCustomSpintax = () => {
    const validOptions = customOptions.filter((opt) => opt.trim() !== '');
    if (validOptions.length >= 2) {
      onInsertSpintax(`{${validOptions.join('|')}}`);
      setCustomOptions(['', '']);
      setCustomSpintaxOpen(false);
    }
  };

  return (
    <div className="flex items-center gap-1 flex-wrap">
      {/* Spintax dropdown */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className="h-8 gap-1">
            <Braces className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Spintax</span>
            <ChevronDown className="h-3 w-3" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuLabel>Quick Insert</DropdownMenuLabel>
          {SPINTAX_EXAMPLES.map((example) => (
            <DropdownMenuItem
              key={example.label}
              onClick={() => onInsertSpintax(example.template)}
            >
              <span className="flex-1">{example.label}</span>
              <code className="ml-2 text-xs text-muted-foreground">
                {example.template}
              </code>
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setCustomSpintaxOpen(true)}>
            <Shuffle className="mr-2 h-4 w-4" />
            Custom Spintax...
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* Custom spintax popover */}
      <Popover open={customSpintaxOpen} onOpenChange={setCustomSpintaxOpen}>
        <PopoverTrigger asChild>
          <span className="hidden" />
        </PopoverTrigger>
        <PopoverContent className="w-80" align="start">
          <div className="space-y-4">
            <div>
              <h4 className="font-medium mb-1">Custom Spintax</h4>
              <p className="text-sm text-muted-foreground">
                Add options that will be randomly selected
              </p>
            </div>
            <div className="space-y-2">
              {customOptions.map((option, index) => (
                <div key={index} className="flex gap-2">
                  <Input
                    value={option}
                    onChange={(e) =>
                      handleCustomOptionChange(index, e.target.value)
                    }
                    placeholder={`Option ${index + 1}`}
                    className="h-8"
                  />
                  {customOptions.length > 2 && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-8 w-8 p-0"
                      onClick={() => handleRemoveCustomOption(index)}
                    >
                      &times;
                    </Button>
                  )}
                </div>
              ))}
            </div>
            <div className="flex justify-between">
              <Button
                variant="ghost"
                size="sm"
                onClick={handleAddCustomOption}
              >
                + Add option
              </Button>
              <Button
                size="sm"
                onClick={handleInsertCustomSpintax}
                disabled={
                  customOptions.filter((opt) => opt.trim() !== '').length < 2
                }
              >
                Insert
              </Button>
            </div>
          </div>
        </PopoverContent>
      </Popover>

      {/* Merge fields dropdown */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className="h-8 gap-1">
            <User className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Merge Fields</span>
            <ChevronDown className="h-3 w-3" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-56">
          <DropdownMenuLabel>Insert Field</DropdownMenuLabel>
          {MERGE_FIELDS.map((field) => (
            <DropdownMenuItem
              key={field.name}
              onClick={() => onInsertMergeField(field.name)}
            >
              <span className="flex-1">{field.label}</span>
              <code className="text-xs text-muted-foreground">
                {`{{${field.name}}}`}
              </code>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      {/* Preview toggle */}
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant={showPreview ? 'secondary' : 'ghost'}
              size="sm"
              className="h-8"
              onClick={onTogglePreview}
            >
              {showPreview ? (
                <EyeOff className="h-3.5 w-3.5" />
              ) : (
                <Eye className="h-3.5 w-3.5" />
              )}
              <span className="hidden sm:inline ml-1">Preview</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            {showPreview ? 'Hide preview' : 'Show preview'}
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>

      {/* Spacer */}
      <div className="flex-1" />

      {/* Validation status */}
      {text && (
        <div className="flex items-center gap-2">
          {variations > 1 && (
            <Badge variant="secondary" className="text-xs">
              {variations.toLocaleString()} variations
            </Badge>
          )}
          {validation.isValid ? (
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <div className="flex items-center text-green-600">
                    <Check className="h-4 w-4" />
                  </div>
                </TooltipTrigger>
                <TooltipContent>Spintax is valid</TooltipContent>
              </Tooltip>
            </TooltipProvider>
          ) : (
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <div className="flex items-center text-destructive">
                    <AlertCircle className="h-4 w-4" />
                  </div>
                </TooltipTrigger>
                <TooltipContent className="max-w-xs">
                  <ul className="text-sm space-y-1">
                    {validation.errors.map((error, i) => (
                      <li key={i}>{error}</li>
                    ))}
                  </ul>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          )}
        </div>
      )}
    </div>
  );
}
