#import "ENRMSearchHighlight.h"
#import "ENRMCodeBlockContainerView.h"
#import "ENRMContainerNodeView.h"
#import "EnrichedMarkdownInternalText.h"
#import "TableContainerView.h"
#import "TextViewLayoutManager.h"
#import <objc/runtime.h>
#import <vector>

NSAttributedStringKey const ENRMSearchHighlightBackgroundAttributeName = @"ENRMSearchHighlightBackground";

static char kENRMPreviousSearchHighlightRangesKey;

static BOOL ENRMColorsEqual(RCTUIColor *_Nullable a, RCTUIColor *_Nullable b)
{
  if (a == b) {
    return YES;
  }
  if (!a || !b) {
    return NO;
  }
  return [a isEqual:b];
}

@implementation ENRMSearchHighlightConfig

- (BOOL)isEqualToConfig:(nullable ENRMSearchHighlightConfig *)other
{
  if (self == other) {
    return YES;
  }
  if (!other) {
    return NO;
  }
  if (self.occurrenceIndex != other.occurrenceIndex || self.expectedMatchCount != other.expectedMatchCount) {
    return NO;
  }
  if (![(self.blockText ?: @"") isEqualToString:(other.blockText ?: @"")]) {
    return NO;
  }
  if (![self.ranges isEqualToArray:other.ranges]) {
    return NO;
  }
  if (!ENRMColorsEqual(self.backgroundColor, other.backgroundColor)) {
    return NO;
  }
  if (!ENRMColorsEqual(self.foregroundColor, other.foregroundColor)) {
    return NO;
  }
  return YES;
}

@end

static inline BOOL ENRMIsWhitespaceCode(unichar code)
{
  return code == 0x20 || code == 0x09 || code == 0x0A || code == 0x0B || code == 0x0C || code == 0x0D ||
         code == 0xA0 || code == 0xFEFF || (code >= 0x2000 && code <= 0x200A) || code == 0x2028 || code == 0x2029 ||
         code == 0x202F || code == 0x205F || code == 0x3000;
}

static inline BOOL ENRMIsIgnorablePlaceholder(unichar code)
{
  return code == 0xFFFC || code == 0x200B;
}

NSArray<NSValue *> *_Nullable ENRMAlignBlockRanges(NSString *sourceBlock, NSString *renderedBlock,
                                                   NSArray<NSValue *> *ranges)
{
  NSUInteger sLen = sourceBlock.length;
  NSUInteger rLen = renderedBlock.length;
  if (sLen == 0 || rLen == 0 || ranges.count == 0) {
    return nil;
  }

  for (NSValue *val in ranges) {
    NSRange r = val.rangeValue;
    if (r.length == 0 || r.location > sLen || r.length > sLen - r.location) {
      return nil;
    }
  }

  std::vector<NSUInteger> charStart(sLen, 0);
  std::vector<NSUInteger> charEnd(sLen, 0);
  NSUInteger si = 0;
  NSUInteger ri = 0;

  while (si < sLen) {
    while (ri < rLen && ENRMIsIgnorablePlaceholder([renderedBlock characterAtIndex:ri])) {
      ri += 1;
    }

    unichar sc = [sourceBlock characterAtIndex:si];
    if (ENRMIsWhitespaceCode(sc)) {
      NSUInteger sRunStart = si;
      while (si < sLen && ENRMIsWhitespaceCode([sourceBlock characterAtIndex:si])) {
        si += 1;
      }
      NSUInteger rRunStart = ri;
      NSUInteger rRunEnd = ri;
      while (ri < rLen) {
        unichar rc = [renderedBlock characterAtIndex:ri];
        if (ENRMIsWhitespaceCode(rc)) {
          rRunEnd = ri + 1;
          ri += 1;
        } else if (ENRMIsIgnorablePlaceholder(rc)) {
          ri += 1;
        } else {
          break;
        }
      }
      BOOL isEdge = (sRunStart == 0 || si == sLen);
      if (!isEdge && rRunEnd == rRunStart) {
        return nil;
      }
      for (NSUInteger k = sRunStart; k < si; k += 1) {
        charStart[k] = rRunStart;
        charEnd[k] = rRunEnd;
      }
      continue;
    }

    if (ri >= rLen || sc != [renderedBlock characterAtIndex:ri]) {
      return nil;
    }
    charStart[si] = ri;
    charEnd[si] = ri + 1;
    si += 1;
    ri += 1;
  }

  while (ri < rLen) {
    unichar rc = [renderedBlock characterAtIndex:ri];
    if (!ENRMIsWhitespaceCode(rc) && !ENRMIsIgnorablePlaceholder(rc)) {
      return nil;
    }
    ri += 1;
  }

  NSMutableArray<NSValue *> *mapped = [NSMutableArray arrayWithCapacity:ranges.count];
  for (NSValue *val in ranges) {
    NSRange r = val.rangeValue;
    NSUInteger start = charStart[r.location];
    NSUInteger end = charEnd[r.location + r.length - 1];
    if (end <= start) {
      return nil;
    }
    [mapped addObject:[NSValue valueWithRange:NSMakeRange(start, end - start)]];
  }
  return mapped;
}

void ENRMClearSearchHighlightOnTextView(ENRMPlatformTextView *_Nullable textView)
{
  if (!textView) {
    return;
  }
  NSArray<NSValue *> *previous = objc_getAssociatedObject(textView, &kENRMPreviousSearchHighlightRangesKey);
  NSLayoutManager *layoutManager = textView.layoutManager;
  BOOL hadLayoutHighlights = NO;
  if ([layoutManager isKindOfClass:[TextViewLayoutManager class]]) {
    TextViewLayoutManager *tvlm = (TextViewLayoutManager *)layoutManager;
    hadLayoutHighlights = tvlm.searchHighlightRanges.count > 0 || tvlm.searchHighlightBackgroundColor != nil;
    tvlm.searchHighlightRanges = nil;
    tvlm.searchHighlightBackgroundColor = nil;
  }
  if (previous.count == 0 && !hadLayoutHighlights) {
    return;
  }
  objc_setAssociatedObject(textView, &kENRMPreviousSearchHighlightRangesKey, nil, OBJC_ASSOCIATION_COPY_NONATOMIC);

  NSUInteger storageLength = textView.textStorage.length;
  if (layoutManager && storageLength > 0) {
    NSRange fullRange = NSMakeRange(0, storageLength);
    for (NSValue *val in previous) {
      NSRange clamped = NSIntersectionRange(val.rangeValue, fullRange);
      if (clamped.length == 0) {
        continue;
      }
      [layoutManager invalidateDisplayForCharacterRange:clamped];
    }
  }
  ENRMSetNeedsDisplay(textView);
}

static void ENRMApplyTemporaryHighlightToTextView(ENRMPlatformTextView *textView, NSArray<NSValue *> *ranges,
                                                  RCTUIColor *backgroundColor, RCTUIColor *_Nullable foregroundColor)
{
  (void)foregroundColor;
  ENRMClearSearchHighlightOnTextView(textView);
  if (!textView || ranges.count == 0 || !backgroundColor) {
    return;
  }
  NSLayoutManager *layoutManager = textView.layoutManager;
  NSUInteger storageLength = textView.textStorage.length;
  if (![layoutManager isKindOfClass:[TextViewLayoutManager class]] || storageLength == 0) {
    return;
  }

  NSRange fullRange = NSMakeRange(0, storageLength);
  NSMutableArray<NSValue *> *applied = [NSMutableArray arrayWithCapacity:ranges.count];
  for (NSValue *val in ranges) {
    NSRange clamped = NSIntersectionRange(val.rangeValue, fullRange);
    if (clamped.length == 0) {
      continue;
    }
    [applied addObject:[NSValue valueWithRange:clamped]];
  }
  if (applied.count > 0) {
    TextViewLayoutManager *tvlm = (TextViewLayoutManager *)layoutManager;
    tvlm.searchHighlightRanges = applied;
    tvlm.searchHighlightBackgroundColor = backgroundColor;
    for (NSValue *val in applied) {
      [layoutManager invalidateDisplayForCharacterRange:val.rangeValue];
    }
    objc_setAssociatedObject(textView, &kENRMPreviousSearchHighlightRangesKey, applied, OBJC_ASSOCIATION_COPY_NONATOMIC);
    ENRMSetNeedsDisplay(textView);
  }
}

static void ENRMClearSearchHighlightTree(NSArray<RCTUIView *> *segmentViews)
{
  for (RCTUIView *segment in segmentViews) {
    if ([segment isKindOfClass:[EnrichedMarkdownInternalText class]]) {
      ENRMClearSearchHighlightOnTextView(((EnrichedMarkdownInternalText *)segment).textView);
    } else if ([segment isKindOfClass:[ENRMCodeBlockContainerView class]]) {
      [(ENRMCodeBlockContainerView *)segment applySearchHighlightRanges:nil backgroundColor:nil foregroundColor:nil];
    } else if ([segment isKindOfClass:[TableContainerView class]]) {
      [(TableContainerView *)segment clearSearchHighlight];
    } else if ([segment isKindOfClass:[ENRMContainerNodeView class]]) {
      ENRMClearSearchHighlightTree(((ENRMContainerNodeView *)segment).segmentViews);
    }
  }
}

typedef NS_ENUM(NSInteger, ENRMHighlightTargetKind) {
  ENRMHighlightTargetKindTextView,
  ENRMHighlightTargetKindCodeBlock,
  ENRMHighlightTargetKindTableCell,
};

@interface ENRMRenderedBlockTarget : NSObject
@property (nonatomic, assign) ENRMHighlightTargetKind kind;
@property (nonatomic, strong, nullable) ENRMPlatformTextView *textView;
@property (nonatomic, assign) NSUInteger textBaseOffset;
@property (nonatomic, strong, nullable) ENRMCodeBlockContainerView *codeBlockView;
@property (nonatomic, strong, nullable) TableContainerView *tableView;
@property (nonatomic, assign) NSInteger tableRow;
@property (nonatomic, assign) NSInteger tableCol;
@property (nonatomic, copy) NSString *renderedText;
@end

@implementation ENRMRenderedBlockTarget
@end

static void ENRMCollectRenderedBlocks(NSArray<RCTUIView *> *segmentViews,
                                      NSMutableArray<ENRMRenderedBlockTarget *> *outTargets)
{
  for (RCTUIView *segment in segmentViews) {
    if ([segment isKindOfClass:[EnrichedMarkdownInternalText class]]) {
      EnrichedMarkdownInternalText *textSegment = (EnrichedMarkdownInternalText *)segment;
      ENRMPlatformTextView *textView = textSegment.textView;
      NSString *fullString = textView.textStorage.string;
      if (fullString.length == 0) {
        continue;
      }
      NSArray<NSValue *> *blockRanges = textSegment.textBlockRanges;
      if (blockRanges.count > 0) {
        for (NSValue *val in blockRanges) {
          NSRange r = val.rangeValue;
          if (r.length == 0 || r.location >= fullString.length) {
            continue;
          }
          NSRange clamped = NSIntersectionRange(r, NSMakeRange(0, fullString.length));
          if (clamped.length == 0) {
            continue;
          }
          ENRMRenderedBlockTarget *target = [[ENRMRenderedBlockTarget alloc] init];
          target.kind = ENRMHighlightTargetKindTextView;
          target.textView = textView;
          target.textBaseOffset = clamped.location;
          target.renderedText = [fullString substringWithRange:clamped];
          [outTargets addObject:target];
        }
      } else {
        ENRMRenderedBlockTarget *target = [[ENRMRenderedBlockTarget alloc] init];
        target.kind = ENRMHighlightTargetKindTextView;
        target.textView = textView;
        target.textBaseOffset = 0;
        target.renderedText = fullString;
        [outTargets addObject:target];
      }
    } else if ([segment isKindOfClass:[ENRMCodeBlockContainerView class]]) {
      ENRMCodeBlockContainerView *codeView = (ENRMCodeBlockContainerView *)segment;
      NSString *code = codeView.cachedCode;
      if (code.length == 0) {
        continue;
      }
      ENRMRenderedBlockTarget *target = [[ENRMRenderedBlockTarget alloc] init];
      target.kind = ENRMHighlightTargetKindCodeBlock;
      target.codeBlockView = codeView;
      target.renderedText = code;
      [outTargets addObject:target];
    } else if ([segment isKindOfClass:[TableContainerView class]]) {
      TableContainerView *tableView = (TableContainerView *)segment;
      NSArray<NSArray<NSString *> *> *cellRows = [tableView cellRenderedStrings];
      for (NSUInteger r = 0; r < cellRows.count; r++) {
        NSArray<NSString *> *cols = cellRows[r];
        for (NSUInteger c = 0; c < cols.count; c++) {
          NSString *cellText = cols[c];
          if (cellText.length == 0) {
            continue;
          }
          ENRMRenderedBlockTarget *target = [[ENRMRenderedBlockTarget alloc] init];
          target.kind = ENRMHighlightTargetKindTableCell;
          target.tableView = tableView;
          target.tableRow = (NSInteger)r;
          target.tableCol = (NSInteger)c;
          target.renderedText = cellText;
          [outTargets addObject:target];
        }
      }
    } else if ([segment isKindOfClass:[ENRMContainerNodeView class]]) {
      ENRMCollectRenderedBlocks(((ENRMContainerNodeView *)segment).segmentViews, outTargets);
    }
  }
}

static void ENRMResolveHighlightColors(ENRMSearchHighlightConfig *config, StyleConfig *_Nullable styleConfig,
                                       RCTUIColor *_Nullable *_Nonnull outBg, RCTUIColor *_Nullable *_Nonnull outFg)
{
  *outBg = config.backgroundColor ?: styleConfig.highlightBackgroundColor;
  *outFg = config.foregroundColor;
}

static void ENRMApplyTargetHighlight(ENRMRenderedBlockTarget *target, NSArray<NSValue *> *localRanges,
                                     RCTUIColor *bgColor, RCTUIColor *_Nullable fgColor)
{
  switch (target.kind) {
    case ENRMHighlightTargetKindTextView: {
      NSMutableArray<NSValue *> *shifted = [NSMutableArray arrayWithCapacity:localRanges.count];
      for (NSValue *val in localRanges) {
        NSRange r = val.rangeValue;
        [shifted addObject:[NSValue valueWithRange:NSMakeRange(target.textBaseOffset + r.location, r.length)]];
      }
      ENRMApplyTemporaryHighlightToTextView(target.textView, shifted, bgColor, fgColor);
      break;
    }
    case ENRMHighlightTargetKindCodeBlock:
      [target.codeBlockView applySearchHighlightRanges:localRanges backgroundColor:bgColor foregroundColor:fgColor];
      break;
    case ENRMHighlightTargetKindTableCell:
      [target.tableView applySearchHighlightAtRow:target.tableRow
                                              col:target.tableCol
                                           ranges:localRanges
                                  backgroundColor:bgColor
                                  foregroundColor:fgColor];
      break;
  }
}

void ENRMApplySearchHighlightToSegmentViews(NSArray<RCTUIView *> *segmentViews,
                                            ENRMSearchHighlightConfig *_Nullable config,
                                            StyleConfig *_Nullable styleConfig)
{
  ENRMClearSearchHighlightTree(segmentViews);
  if (!config || config.ranges.count == 0) {
    return;
  }

  RCTUIColor *bgColor = nil;
  RCTUIColor *fgColor = nil;
  ENRMResolveHighlightColors(config, styleConfig, &bgColor, &fgColor);
  if (!bgColor) {
    return;
  }

  // Direct rendered-text offset mode when blockText is empty.
  if (config.blockText.length == 0) {
    for (RCTUIView *segment in segmentViews) {
      if ([segment isKindOfClass:[EnrichedMarkdownInternalText class]]) {
        ENRMApplyTemporaryHighlightToTextView(((EnrichedMarkdownInternalText *)segment).textView, config.ranges,
                                              bgColor, fgColor);
        return;
      }
    }
    return;
  }

  NSMutableArray<ENRMRenderedBlockTarget *> *targets = [NSMutableArray array];
  ENRMCollectRenderedBlocks(segmentViews, targets);
  if (targets.count == 0) {
    return;
  }

  NSMutableArray<ENRMRenderedBlockTarget *> *matchedTargets = [NSMutableArray array];
  NSMutableArray<NSArray<NSValue *> *> *matchedRanges = [NSMutableArray array];
  for (ENRMRenderedBlockTarget *target in targets) {
    NSArray<NSValue *> *aligned = ENRMAlignBlockRanges(config.blockText, target.renderedText, config.ranges);
    if (aligned.count > 0) {
      [matchedTargets addObject:target];
      [matchedRanges addObject:aligned];
    }
  }

  if (matchedTargets.count == 0) {
    return;
  }
  if (config.expectedMatchCount > 0 && (NSInteger)matchedTargets.count != config.expectedMatchCount) {
    // Fail closed when duplicate block count does not match source provenance.
    return;
  }
  if (config.occurrenceIndex < 0 || (NSUInteger)config.occurrenceIndex >= matchedTargets.count) {
    return;
  }

  ENRMApplyTargetHighlight(matchedTargets[(NSUInteger)config.occurrenceIndex],
                           matchedRanges[(NSUInteger)config.occurrenceIndex], bgColor, fgColor);
}

void ENRMApplySearchHighlightToSingleTextView(ENRMPlatformTextView *_Nullable textView,
                                              NSArray<NSValue *> *_Nullable blockRanges,
                                              ENRMSearchHighlightConfig *_Nullable config,
                                              StyleConfig *_Nullable styleConfig)
{
  ENRMClearSearchHighlightOnTextView(textView);
  if (!textView || !config || config.ranges.count == 0) {
    return;
  }

  RCTUIColor *bgColor = nil;
  RCTUIColor *fgColor = nil;
  ENRMResolveHighlightColors(config, styleConfig, &bgColor, &fgColor);
  if (!bgColor) {
    return;
  }

  NSString *fullString = textView.textStorage.string;
  if (fullString.length == 0) {
    return;
  }

  if (config.blockText.length == 0) {
    ENRMApplyTemporaryHighlightToTextView(textView, config.ranges, bgColor, fgColor);
    return;
  }

  NSArray<NSValue *> *effectiveBlocks =
      blockRanges.count > 0 ? blockRanges : @[ [NSValue valueWithRange:NSMakeRange(0, fullString.length)] ];
  NSMutableArray<NSArray<NSValue *> *> *matchedRanges = [NSMutableArray array];
  for (NSValue *val in effectiveBlocks) {
    NSRange r = NSIntersectionRange(val.rangeValue, NSMakeRange(0, fullString.length));
    if (r.length == 0) {
      continue;
    }
    NSString *substring = [fullString substringWithRange:r];
    NSArray<NSValue *> *aligned = ENRMAlignBlockRanges(config.blockText, substring, config.ranges);
    if (aligned.count > 0) {
      NSMutableArray<NSValue *> *shifted = [NSMutableArray arrayWithCapacity:aligned.count];
      for (NSValue *rangeVal in aligned) {
        NSRange local = rangeVal.rangeValue;
        [shifted addObject:[NSValue valueWithRange:NSMakeRange(r.location + local.location, local.length)]];
      }
      [matchedRanges addObject:shifted];
    }
  }

  if (matchedRanges.count == 0) {
    return;
  }
  if (config.expectedMatchCount > 0 && (NSInteger)matchedRanges.count != config.expectedMatchCount) {
    return;
  }
  if (config.occurrenceIndex < 0 || (NSUInteger)config.occurrenceIndex >= matchedRanges.count) {
    return;
  }

  ENRMApplyTemporaryHighlightToTextView(textView, matchedRanges[(NSUInteger)config.occurrenceIndex], bgColor, fgColor);
}
