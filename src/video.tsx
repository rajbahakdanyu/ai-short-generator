import {Composition, registerRoot} from 'remotion';
import {Short, shortHeight, shortWidth} from './composition.tsx';
import {DiagramClip} from './diagram.tsx';
import {compositionDimensions, defaultAspectRatio, totalFramesFor} from './scene-layout.ts';
import {FPS} from './timing.ts';

registerRoot(() => (
  <>
    <Composition
      id="EducationalShort"
      component={Short}
      width={shortWidth}
      height={shortHeight}
      fps={FPS}
      durationInFrames={FPS}
      defaultProps={{scenes: [], aspectRatio: defaultAspectRatio}}
      calculateMetadata={({props}) => {
        const dimensions = compositionDimensions(props.aspectRatio);
        return {
          width: dimensions.width,
          height: dimensions.height,
          durationInFrames: Math.max(1, totalFramesFor(props.scenes)),
        };
      }}
    />
    <Composition
      id="DiagramClip"
      component={DiagramClip}
      width={720}
      height={1280}
      fps={FPS}
      durationInFrames={FPS * 3}
      defaultProps={{heading: '', layout: 'pipeline' as const, labels: ['', '', '']}}
    />
  </>
));
