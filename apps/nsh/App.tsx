import { View, mount } from 'nsh'
import { NavStack } from 'nsh/base'
import { Window } from 'nsh/desktop'
import { nav } from './nav'
import { ReviewPage } from './pages/Review'
import { Workbench } from './pages/Workbench'

function App() {
  return (
    <Window
      id="workbench"
      title="视频翻译助手"
      defaultSize={{ width: 1120, height: 760 }}
      titleBar={{ style: 'hidden', height: 56 }}
    >
      <View class="flex-1 bg-background">
        <NavStack state={nav} class="flex-1">
          {route =>
            route.name === 'review' ? (
              <ReviewPage id={route.id} />
            ) : (
              <Workbench />
            )
          }
        </NavStack>
      </View>
    </Window>
  )
}

mount(App)
