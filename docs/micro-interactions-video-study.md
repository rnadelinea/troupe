# Microinteractions for Troupe · Video study

**Source** · Kole Jain, [11 Micro Animations That Will Instantly Level Up Your UI](https://www.youtube.com/watch?v=ld1zhQMXxXU) · 8 min 25 sec · [Creator’s companion Figma resource](https://www.kolejain.com/resources?scrollTo=microanimations)

**Scope** · Design notes only. The chapter links follow the creator’s timestamps. I reviewed the English auto-captions and YouTube storyboard frames across the full runtime. Continuous playback was unavailable, so timing values below come from the narration. I haven’t inspected the companion Figma file. The Troupe examples and recommendations are my interpretation.

## What’s worth taking from the video

The strongest example happens [near 6:50](https://www.youtube.com/watch?v=ld1zhQMXxXU&t=410s). As the top card leaves a stack, the card behind it already starts moving into place. That overlap tells you what a completed swipe will do before you let go. If the second card waited until release, you’d see two separate events and have to infer their relationship.

That idea carries through the whole tutorial. A moving label can say *this is interactive*. A contracting button can say *I felt your press*. A toast can say *your change was saved*. Those are three distinct messages. Combining them into a single flourish makes it harder to tell whether the action succeeded.

For Troupe’s quieter, Apple-inspired direction, the best starting points are **press feedback, one evolving status message, and search that opens ready to type**. Only the search chapter explicitly uses Apple as a reference. The rest of the video draws from several products and design studios.

## Chapter guide

| Jump | Interaction | What changes | Troupe fit |
| --- | --- | --- | --- |
| [00:14](https://www.youtube.com/watch?v=ld1zhQMXxXU&t=14s) | Button | Label position on hover, scale on press | Strong for press feedback |
| [01:02](https://www.youtube.com/watch?v=ld1zhQMXxXU&t=62s) | Keyboard shortcut | Individual key states, then confirmation | Only for real desktop shortcuts |
| [01:39](https://www.youtube.com/watch?v=ld1zhQMXxXU&t=99s) | Toast | One card progresses from activity to outcome | Strong for edits and exports |
| [02:13](https://www.youtube.com/watch?v=ld1zhQMXxXU&t=133s) | Avatar label | A name lifts into view beside a face | Useful for collaborators |
| [03:22](https://www.youtube.com/watch?v=ld1zhQMXxXU&t=202s) | Shimmer | Highlight travels around an outline | Low priority |
| [04:19](https://www.youtube.com/watch?v=ld1zhQMXxXU&t=259s) | Tooltip | A pause reveals an icon’s meaning | Strong for compact desktop tools |
| [05:05](https://www.youtube.com/watch?v=ld1zhQMXxXU&t=305s) | Text preview | A phrase reveals related imagery | Selective use in discovery |
| [05:40](https://www.youtube.com/watch?v=ld1zhQMXxXU&t=340s) | Step progress | A line connects completed milestones | Useful for genuine multi-step flows |
| [06:12](https://www.youtube.com/watch?v=ld1zhQMXxXU&t=372s) | Card swipe | The whole stack responds to a drag | Useful where dismissal is safe |
| [07:04](https://www.youtube.com/watch?v=ld1zhQMXxXU&t=424s) | Search | A compact icon becomes a field | Strong in a crowded toolbar |
| [07:42](https://www.youtube.com/watch?v=ld1zhQMXxXU&t=462s) | Comparison | One value slides into another’s place | Useful for previews, with care |

## The eleven interactions

### 1. Give hover and press different jobs

[Watch the example and mask setup · 00:32](https://www.youtube.com/watch?v=ld1zhQMXxXU&t=32s)

Jain shows a dark booking button whose wording rolls upward. The silhouette stays recognizable throughout. On press, the button contracts. The pointer crossing the boundary and the user committing to an action each get their own response.

**Prototype construction**

1. Size a clipping area to one line of text. Stack two identical labels one line apart inside it.
2. In the hover variant, translate the pair together until the second copy occupies the first copy’s position.
3. Add a temporary pressed variant that scales the button down. On release, return to whichever state the pointer warrants.
4. To change the direction, move both copies along the same horizontal or diagonal path. Keep the resting alignment identical.

**Troupe interpretation.** Try the press response on *Add to plan*. Keep *Save*, *Cancel*, and destructive labels still while people read them. The clickable area should retain its size. If the pointer leaves during a press, release the visual state without implying the action ran. A duplicated visual label needs only one accessible name.

### 2. Teach a shortcut while someone uses it

[Watch the key sequence · 01:12](https://www.youtube.com/watch?v=ld1zhQMXxXU&t=72s)

The Rainbow Wallet reference turns a shortcut into a small rehearsal. The prototype displays a row of keycaps. Individual keys light up as they’re held, then the full combination produces confirmation. A partly illuminated row tells the learner which key is missing.

**Prototype construction.** Start with every key at rest. Add partial combinations and a completed state. Jain substitutes X and A for modifier inputs in his demonstration. Treat that as a constraint of this particular prototype. The visible shortcut and the actual binding in a shipped product should agree.

**Troupe interpretation.** A desktop shortcut guide could respond as someone tries a command. Clear held states on release or window blur. Keep ordinary typing safe in notes, place names, and search. A shortcut that opens search already has a visible result, so the new field can serve as confirmation.

### 3. Keep a toast in place as the outcome changes

[Watch the loading and success states · 01:54](https://www.youtube.com/watch?v=ld1zhQMXxXU&t=114s)

After discussing Vercel and Linear, Jain builds a dark notification with a progress indicator and a success treatment. The entrance brings the message into view. Changes inside the card tell the rest of the story. A small particle burst marks the celebratory version.

**Prototype construction.** Connect the entering card, active indicator, and completed state with timed transitions and a click trigger. Keep the card anchored so the viewer can track the changing status without searching the screen.

**Troupe interpretation.** A prototype can advance on a timer. A real export should advance when the work completes.

| Event | Suggested message | Behavior |
| --- | --- | --- |
| Export starts | Preparing itinerary… | Show activity when the wait is noticeable |
| File becomes available | Itinerary ready | Offer the available file action |
| Export fails | Couldn’t prepare itinerary | Keep Retry available and preserve the chosen options |
| A stop moves successfully | Moved lunch to 1:30 PM | Offer Undo instead of a celebration |

For a frequent edit, the changed time and Undo action carry most of the value. Keep the action reachable while hovered or focused. Announce the outcome once and leave keyboard focus with the person’s task.

### 4. Attach a name to a face

[Watch the label construction · 02:31](https://www.youtube.com/watch?v=ld1zhQMXxXU&t=151s) · [Spring settings · 03:05](https://www.youtube.com/watch?v=ld1zhQMXxXU&t=185s)

A row of overlapping headshots uses the space above each face for a small name pill. The tilt gives it character. Its position identifies exactly which person the name belongs to.

**Prototype construction**

1. Create the visible state first. Wrap the name in Auto Layout, add comfortable spacing, round the ends, and use a dark fill with light lettering.
2. Place the pill near its avatar and rotate it slightly. Duplicate the frame so the tag exists in both states.
3. Lower the hidden copy slightly and set opacity to zero. Match the layers across frames for Smart Animate.
4. Connect hover to the revealed state. Jain gives **500 ms, stiffness 636, damping 24** for this example. These are Figma settings for the tag. They don’t establish a duration for every interaction.

**Troupe interpretation.** In a shared trip, reveal the traveler’s name immediately on deliberate focus. Keep the pill upright for a calmer feel. Moving between adjacent avatars should replace the active name cleanly. On touch, a participant list can expose all names without guessing which face to press.

### 5. Make light travel around a fixed outline

[Watch the masking technique · 03:41](https://www.youtube.com/watch?v=ld1zhQMXxXU&t=221s)

The glowing edge is a narrow window onto a much larger moving shape. This explains how the highlight can turn corners while the card’s geometry stays completely still.

**Prototype construction.** Subtract a smaller rounded rectangle from a larger one to create a hollow border. Place a circle with an angular gradient behind that outline. Mask the gradient to the border and rotate the circle around its center. Only the slice crossing the ring is visible.

**What to look for.** A constant rotation sweeps across different parts of a wide rectangle at different apparent speeds. Jain points out faster travel on the short sides and includes a pause/play control. A highlight following the perimeter by distance would have a different rhythm.

**Troupe interpretation.** Skip the loop on sheets, fields, and itinerary cards. A luminous outline competes with keyboard focus and can make a finished action look busy. If an exceptional moment ever merits a highlight, consider a single pass with a static fallback.

### 6. Use a delay to distinguish curiosity from passing through

[Watch the Obsidian reference · 04:26](https://www.youtube.com/watch?v=ld1zhQMXxXU&t=266s) · [Trigger setup · 04:43](https://www.youtube.com/watch?v=ld1zhQMXxXU&t=283s)

An icon rail can become unreadable if every passing pointer triggers a label. The demo gives the user a moment to settle on one icon. The helpful detail is the intermediate waiting state.

| State | Event | Next state |
| --- | --- | --- |
| Hidden | Pointer enters | Waiting |
| Waiting | Pointer leaves early | Hidden, with the pending reveal canceled |
| Waiting | Pointer stays for **1,000 ms** | Visible |
| Visible | Pointer leaves the target and tooltip | Hidden |

Jain uses separate enter and leave triggers and adds a bounce to the reveal. The one second is the dwell time before the reveal begins. The captions don’t specify the bounce parameters.

**Troupe interpretation.** A small clock control could explain *Clear start time*. Keyboard focus should make the explanation available without a pointer. Escape should dismiss it. Give the icon an accessible name independently. If tapping the wrong control could lose work, put its meaning in the visible interface.

### 7. Let a phrase reveal its subject

[Watch the references and prototype · 05:09](https://www.youtube.com/watch?v=ld1zhQMXxXU&t=309s)

Figma Community and Ace Studio illustrate how an emphasized phrase can summon relevant imagery. In the prototype, small graphic elements appear around a central headline. The sentence stays in place, so the reader can keep reading while the visuals supply an example.

**Prototype construction.** Give each phrase its own hover destination. Keep the text frame fixed across variants. Place related images around the phrase in the active frame and reverse the transition on exit. Check the negative space at both ends of every line.

**Troupe interpretation.** In Explore, a place name could reveal one small photo to distinguish similar destinations. Reserve enough room that it never covers the next result or catches the pointer. A missing image should leave a complete, useful place name. In the hourly schedule, times and neighboring stops deserve the space.

### 8. Draw progress through the milestones

[Watch the Linear reference · 05:48](https://www.youtube.com/watch?v=ld1zhQMXxXU&t=348s) · [Mask setup · 05:55](https://www.youtube.com/watch?v=ld1zhQMXxXU&t=355s)

The import example uses a horizontal route with circular checkpoints. Color appears to trace the connecting line and the circles in one gesture. The rest of the form changes more quietly, making the active step easy to locate.

**Prototype construction.** Use the complete path, including the circles, as a mask. Move a purple rectangle beneath it. Each new position exposes the next section of the path. Fade supporting elements as the current step changes. The mask keeps the geometry identical throughout.

**Troupe interpretation.** A future import flow might have *Choose file → Match columns → Review*. Advance after the previous step is accepted. If validation fails, keep the current milestone active and identify the field that needs attention. Going back should restore prior input and show the current position. A short edit sheet gains little from a step indicator.

### 9. Move the stack during the swipe

[Watch the stack assembly · 06:31](https://www.youtube.com/watch?v=ld1zhQMXxXU&t=391s) · [Critical overlap · 06:50](https://www.youtube.com/watch?v=ld1zhQMXxXU&t=410s)

Jain adapts a Dub sidebar idea into a notification stack near the bottom right. The front card rotates away and fades out. The recessed cards grow and move down as the top card leaves. Their shared movement gives the user a preview of what comes next.

**Prototype construction.** Lay out the cards separately, then stack them with different sizes and offsets. In the outgoing variant, rotate the front card out of the way and reduce its opacity to zero. Promote each remaining card one position. Connect the whole composition to the drag.

**Suggested behavior beyond the demo**

| Gesture | Front card | Next card |
| --- | --- | --- |
| Drag begins | Follows the pointer | Starts moving toward the front |
| Drag reverses | Unwinds with the pointer | Retreats proportionally |
| Release short of commitment | Settles back | Restores the original offset |
| Dismissal accepted | Leaves and becomes inactive | Settles into the same front position |

**Troupe interpretation.** This could work for optional tips or ideas. Keep a visible Dismiss button and avoid assigning deletion to the same gesture. In Plan, dragging a stop already communicates scheduling intent. An additional swipe action there could conflict with scrolling, resizing, or rescheduling.

### 10. Make search feel like one continuous control

[Watch Apple’s example · 07:21](https://www.youtube.com/watch?v=ld1zhQMXxXU&t=441s) · [Three-frame prototype · 07:27](https://www.youtube.com/watch?v=ld1zhQMXxXU&t=447s)

The compact magnifier gives way to an open search field. Jain draws attention to the lens disappearing into the circular shape. That shared shape helps the eye follow the transformation even as the control’s width changes.

**Prototype construction.** Use three frames. Start with the compact icon, connect a click to the intermediate shape, then use a short delay to reach the expanded field. The narration gives no exact delay. The intermediate shape is the piece to study when replaying this section.

**Troupe interpretation.** In a tight toolbar, preserve one end of the field as its anchor. Focus the input on activation so immediate typing is captured, including the first character. Keep a clear exit and return focus to the trigger when search closes. If a query remains active, keep it visible or show a clear filter indicator.

In *Add a place*, search is already a central task. Keeping the field open saves a tap. The compact treatment earns its place only where people usually come to do something else.

### 11. Preview a different value in the same place

[Watch the Dub comparison · 07:47](https://www.youtube.com/watch?v=ld1zhQMXxXU&t=467s) · [Alternative treatment · 08:00](https://www.youtube.com/watch?v=ld1zhQMXxXU&t=480s)

Dub previews the higher allowance available after an upgrade. Jain replaces the crossed-out value with a sliding substitution. The surrounding label and row remain stable. This works when someone can remember the original value for the brief comparison.

**Prototype construction.** Align the two values in a fixed slot. On hover, move the current value out as the preview moves in. Restore the original when the pointer leaves. Reserve space for the wider value so surrounding controls stay still.

**Troupe interpretation.** While considering a later train, preview the new arrival beside a clear *Proposed* label. If the person needs to weigh a connection, show both times together, for example *Arrive 14:10 → 14:35 (+25 min)*. A user should never have to repeatedly hover to recover the original time. Committing a schedule change requires a separate action.

## How to choose between similar patterns

| Design question | Choose | Reason |
| --- | --- | --- |
| Who is this person? | Avatar label | The face supplies the anchor. The name completes it. |
| What does this icon do? | Delayed tooltip | The pointer may simply be crossing a toolbar. |
| What does this place look like? | Anchored visual preview | A photo can answer faster than extra copy. |
| Did my press register? | Brief press response | The control itself can acknowledge contact. |
| Did my edit persist? | Updated content and status | A successful press alone cannot establish that work finished. |
| Where am I in a process? | Step indicator | The sequence is known and the user can locate the current step. |
| How much longer will this take? | Measured progress or an activity indicator | A step count cannot predict an unknown wait. |
| Will this change make me late? | Persistent before-and-after comparison | Both times need to remain available for a decision. |

## What this means for Troupe’s sheets and inputs

The tutorial does **not** prescribe modal corner radii, blur strength, input fills, or a universal spring. Its useful contribution here is how a control responds over time. The following are design options for a future review.

### A worked example · editing a stop

1. **Open.** Keep the stop name recognizable as the sheet appears. Give the sheet the main entrance motion. Let its fields arrive together.
2. **Edit.** Leave field labels in place. Show focus immediately. If changing duration updates the end time, change the value where it already sits.
3. **Save.** Acknowledge the press. Keep the action’s width stable while saving. If saving is fast, avoid flashing a loading state.
4. **Succeed.** Update the scheduled stop. Show one concise message with Undo when the change is reversible. A particle burst would compete with the new time the traveler needs to check.
5. **Fail.** Keep the sheet open with the draft intact. Put a correctable error beside its field. Keep a retryable save error near the action.
6. **Cancel.** Return to the originating stop and restore focus. No success message should appear.

### Motion review checklist

- **Purpose.** What does the person learn from the moving element? Could they still complete the task if motion were disabled?
- **Continuity.** Which edge, label, or position remains stable? Does the transition displace the next tap target?
- **Timing.** Is a delay filtering accidental input, sequencing a prototype, or waiting for real work? Keep those three cases distinct.
- **Interruption.** What happens on rapid re-entry, a second tap, a reversed drag, a canceled request, or a slow response arriving after dismissal?
- **Input methods.** Can keyboard and touch users reach every useful detail? Is there a button alternative to a swipe?
- **Reduced motion.** Replace rotation, travel, scale, and spring overshoot with immediate state changes or a brief fade. Preserve active, busy, error, and success information.
- **Repetition.** Would the effect still help after editing ten stops in a row? Remove repeated decoration first.
- **Content extremes.** Consider long place names, wider localized dates, large text, narrow sheets, high contrast, and missing images.

## Suggested order for a future design review

1. **Start with everyday edits.** Compare press feedback, save status, and Undo together. The key question is whether a traveler can tell exactly what changed and recover from a mistake.
2. **Review discoverability.** Consider delayed help for unfamiliar icons and names for collaborators. Keep essential instructions visible.
3. **Review space constraints.** Compare expanded and compact search in each location. Count the extra taps before choosing the compact version.
4. **Reserve specialized motion for a matching task.** Progress needs real milestones, swipes need a safe outcome, and animated comparisons need an unambiguous preview.
5. **Leave decorative loops out of the planner by default.** The itinerary’s time, place, and next action should remain the easiest things to see.

*This document records the study and possible directions. No design decision here has been applied to the app.*
