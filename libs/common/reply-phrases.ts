import { acknowledgements, questions } from './topics'

// Only application-authored strings belong here. The shared report, note text,
// Jira fields and the exact wording approved for standup stay as written.
type Pair = readonly [uk: string, ru: string]
export const messages: Record<string, Pair> = {
  'This agent reply is no longer available.': [
    'Ця відповідь асистента більше недоступна.',
    'Этот ответ ассистента больше недоступен.',
  ],
  'The plan behind this reply changed. Ask again for a current answer.': [
    'План змінився. Запитай ще раз, щоб отримати актуальну відповідь.',
    'План изменился. Спроси ещё раз, чтобы получить актуальный ответ.',
  ],
  'I could not prepare a reply. Please review your notes.': [
    'Не вдалося підготувати відповідь. Переглянь свої нотатки.',
    'Не удалось подготовить ответ. Проверь свои заметки.',
  ],
  'I’ll continue in Ukrainian.': [
    'Добре, продовжимо українською.',
    'Хорошо, продолжим на украинском.',
  ],
  'I’ll continue in Russian.': [
    'Добре, продовжимо російською.',
    'Хорошо, продолжим на русском.',
  ],
  'I haven’t saved anything. Start with “Remember” to keep a private note, or ask me about your plan.':
    [
      'Нічого не збережено. Скажи «Запам’ятай», щоб додати приватну нотатку, або запитай про свій план.',
      'Ничего не сохранено. Скажи «Запомни», чтобы добавить личную заметку, или спроси о своём плане.',
    ],
  'I’ll leave this out of your notebook.': [
    'Не зберігатиму це в нотатках.',
    'Не буду сохранять это в заметках.',
  ],
  'I saved a note. This stays between us.': [
    'Нотатку збережено. Це залишиться між нами.',
    'Заметка сохранена. Это останется между нами.',
  ],
  'I saved a note. Your assistant can share the work update. Review or withdraw it in My notes.':
    [
      'Нотатку збережено. Робочим оновленням можу поділитися з командою. Переглянути або відкликати його можна в My notes.',
      'Заметка сохранена. Рабочим обновлением могу поделиться с командой. Посмотреть или отозвать его можно в My notes.',
    ],
  'Is the pagination cursor settled too?': [
    'А курсор пагінації теж узгодили?',
    'А курсор пагинации тоже согласовали?',
  ],
  'I can’t check the linked work right now. Your private notes are still available.':
    [
      'Поки не вдається перевірити пов’язані завдання. Приватні нотатки доступні.',
      'Пока не получается проверить связанные задачи. Личные заметки доступны.',
    ],
  'The adapter needs a stable response format and pagination cursor. Has either changed?':
    [
      'Адаптеру потрібні стабільний формат відповіді й курсор пагінації. Щось із цього змінилося?',
      'Адаптеру нужны стабильный формат ответа и курсор пагинации. Что-то из этого изменилось?',
    ],
  'Run a standup to check the response format and cursor before starting the adapter.':
    [
      'Запусти дейлік, щоб уточнити формат відповіді й курсор перед роботою над адаптером.',
      'Запусти дейлик, чтобы уточнить формат ответа и курсор перед работой над адаптером.',
    ],
  'I can help with your notes and linked work. Try “What do you remember?” or “What should I work on next?”':
    [
      'Допоможу з нотатками та завданнями. Запитай «Що ти пам’ятаєш?» або «Що робити далі?»',
      'Помогу с заметками и задачами. Спроси «Что ты помнишь?» или «Что делать дальше?»',
    ],
  'Please choose the exact note in My notes. I haven’t removed anything.': [
    'Вибери потрібну нотатку в My notes. Поки нічого не видалено.',
    'Выбери нужную заметку в My notes. Пока ничего не удалено.',
  ],
  'I removed that note and withdrew its contribution to any plan.': [
    'Нотатку видалено. У планах вона більше не враховується.',
    'Заметка удалена. В планах она больше не учитывается.',
  ],
  'I share confirmed project updates automatically. You can review the wording and time limit in My notes.':
    [
      'Автоматично передаю команді підтверджені оновлення. Формулювання і строк доступу можна перевірити в My notes.',
      'Автоматически передаю команде подтверждённые обновления. Формулировку и срок доступа можно проверить в My notes.',
    ],
  'You haven’t shared any current notes. You can review the wording in My notes.':
    [
      'Зараз немає доступних для команди оновлень. Перевір формулювання в My notes.',
      'Сейчас нет доступных команде обновлений. Проверь формулировки в My notes.',
    ],
  'I have no notes from that period.': [
    'За цей період нотаток немає.',
    'За этот период заметок нет.',
  ],
  'Your notebook is empty. What would you like me to remember?': [
    'Нотаток ще немає. Що мені запам’ятати?',
    'Заметок пока нет. Что мне запомнить?',
  ],
  'Nothing was saved for that period.': [
    'За цей період нічого не збережено.',
    'За этот период ничего не сохранено.',
  ],
  'This request was already received. Check your latest notes.': [
    'Цей запит уже отримано. Перевір останні нотатки.',
    'Этот запрос уже получен. Проверь последние заметки.',
  ],
  'Your context changed before I could finish. Please ask again.': [
    'Контекст змінився. Запитай іще раз.',
    'Контекст изменился. Спроси ещё раз.',
  ],
  'I couldn’t finish the response. Please try a shorter message.': [
    'Не вдалося завершити відповідь. Спробуй коротше повідомлення.',
    'Не удалось завершить ответ. Попробуй более короткое сообщение.',
  ],

  'More than one person matches. Please use a unique full name from this project.':
    [
      'У команді кілька людей з таким іменем. Уточни ім’я та прізвище.',
      'В команде несколько человек с таким именем. Уточни имя и фамилию.',
    ],
  'I couldn’t identify that person. Please use their name from this project.': [
    'Не можу знайти цю людину. Назви ім’я так, як воно вказане в проєкті.',
    'Не могу найти этого человека. Назови имя так, как оно указано в проекте.',
  ],
  'That’s your own assistant. Which colleague should I ask?': [
    'Це твій асистент. Кого з колег запитати?',
    'Это твой ассистент. Кого из коллег спросить?',
  ],
  'I can’t verify access to the linked work right now.': [
    'Не вдається перевірити доступ до пов’язаних завдань.',
    'Не получается проверить доступ к связанным задачам.',
  ],
  'Please choose one colleague and one project topic.': [
    'Вибери одного колегу й одну робочу тему.',
    'Выбери одного коллегу и одну рабочую тему.',
  ],
  'Which work item did you accept?': [
    'Яке завдання ти береш на себе?',
    'Какую задачу ты берёшь на себя?',
  ],
  'Which colleague and project topic should I ask about?': [
    'Кого з колег і про що запитати?',
    'Кого из коллег и о чём спросить?',
  ],
  'I can pass on “I accepted the task” or ask a work question. I haven’t sent anything.':
    [
      'Можу передати «Беру завдання на себе» або поставити робоче запитання. Поки нічого не надіслано.',
      'Могу передать «Беру задачу на себя» или задать рабочий вопрос. Пока ничего не отправлено.',
    ],
  'I haven’t sent anything. Please ask one public project question.': [
    'Нічого не надіслано. Постав одне робоче запитання без приватних подробиць.',
    'Ничего не отправлено. Задай один рабочий вопрос без личных подробностей.',
  ],
  'Please ask about one shared dependency, status, blocker or availability.': [
    'Запитай про одну спільну залежність, стан роботи, перешкоду чи доступність.',
    'Спроси об одной общей зависимости, статусе, препятствии или доступности.',
  ],
  'These updates conflict. Please confirm the latest position.': [
    'Оновлення суперечать одне одному. Уточни поточний стан.',
    'Обновления противоречат друг другу. Уточни текущий статус.',
  ],
  'I don’t have a confirmed answer to share.': [
    'Поки немає підтвердженої відповіді.',
    'Пока нет подтверждённого ответа.',
  ],
  'The assistant received the update. Jira is unchanged.': [
    'Асистент отримав оновлення. У Jira нічого не змінилося.',
    'Ассистент получил обновление. В Jira ничего не изменилось.',
  ],
  'Work is in progress.': ['Робота триває.', 'Работа продолжается.'],
  'Work is blocked.': ['Робота заблокована.', 'Работа заблокирована.'],
  'Work is ready for review.': [
    'Робота готова до перевірки.',
    'Работа готова к проверке.',
  ],
  'The current task is complete.': [
    'Поточне завдання виконано.',
    'Текущая задача выполнена.',
  ],
  'Help is needed to unblock the task.': [
    'Щоб продовжити роботу, потрібна допомога.',
    'Чтобы продолжить работу, нужна помощь.',
  ],
  'The response format is stable.': [
    'Формат відповіді стабільний.',
    'Формат ответа стабилен.',
  ],
  'The response format may change.': [
    'Формат відповіді може змінитися.',
    'Формат ответа может измениться.',
  ],
  'The pagination cursor is stable.': [
    'Курсор пагінації стабільний.',
    'Курсор пагинации стабилен.',
  ],
  'The pagination cursor will change.': [
    'Курсор пагінації зміниться.',
    'Курсор пагинации изменится.',
  ],
  'The pagination cursor may change.': [
    'Курсор пагінації може змінитися.',
    'Курсор пагинации может измениться.',
  ],
  'The adapter can be tested with sample responses.': [
    'Адаптер можна перевірити на прикладах відповідей.',
    'Адаптер можно проверить на примерах ответов.',
  ],
  'The adapter cannot be tested with sample responses.': [
    'Адаптер не можна перевірити на прикладах відповідей.',
    'Адаптер нельзя проверить на примерах ответов.',
  ],
  'The staging check is still pending.': [
    'Перевірка на тестовому сервері ще попереду.',
    'Проверка на тестовом сервере ещё впереди.',
  ],
  'The deployed version may be wrong.': [
    'Можливо, розгорнуто іншу версію.',
    'Возможно, развёрнута другая версия.',
  ],
  'Verify staging before testing.': [
    'Перевір версію на сервері перед тестуванням.',
    'Проверь версию на сервере перед тестированием.',
  ],
}

export const meeting: Record<string, Pair> = {
  [questions.status]: [
    'Які новини щодо пов’язаних завдань?',
    'Что нового по связанным задачам?',
  ],
  [questions.format]: [
    'Формат відповіді пошуку вже узгодили?',
    'Формат ответа поиска уже согласовали?',
  ],
  [questions.cursor]: [
    'Адаптер уже може покладатися на курсор пагінації?',
    'Адаптер уже может полагаться на курсор пагинации?',
  ],
  [questions.staging]: [
    'Перевірку на тестовому сервері завершено?',
    'Проверка на тестовом сервере завершена?',
  ],
  [questions.adapter]: [
    'Чи можна почати роботу над адаптером на прикладах відповідей?',
    'Можно начать работу над адаптером на примерах ответов?',
  ],
  [questions.availability]: [
    'Які дні варто врахувати під час планування?',
    'Какие дни стоит учесть при планировании?',
  ],
  [questions.blockers]: [
    'Щось заважає передати роботу?',
    'Что-то мешает передать работу?',
  ],
  [acknowledgements.status!]: [
    'Беру завдання на себе.',
    'Беру задачу на себя.',
  ],
  [acknowledgements.staging!]: [
    'Беру на себе перевірку на тестовому сервері.',
    'Беру на себя проверку на тестовом сервере.',
  ],
  [acknowledgements.adapter!]: [
    'Беру на себе адаптер.',
    'Беру на себя адаптер.',
  ],
  [acknowledgements.cursor!]: [
    'Беру на себе пагінацію.',
    'Беру на себя пагинацию.',
  ],
  [acknowledgements.format!]: [
    'Беру на себе формат відповіді.',
    'Беру на себя формат ответа.',
  ],
  'Which version is actually running on staging?': [
    'Яка версія зараз на тестовому сервері?',
    'Какая версия сейчас на тестовом сервере?',
  ],
  'When can the team review a revised contract?': [
    'Коли команда зможе перевірити оновлений контракт API?',
    'Когда команда сможет проверить обновлённый контракт API?',
  ],
  'When will the target staging build be checked?': [
    'Коли перевірять потрібну збірку на тестовому сервері?',
    'Когда проверят нужную сборку на тестовом сервере?',
  ],
  'What would unblock your task, and who can help?': [
    'Що потрібно, щоб розблокувати твоє завдання, і хто може допомогти?',
    'Что нужно, чтобы разблокировать твою задачу, и кто может помочь?',
  ],
  'Who can review your work before the handoff?': [
    'Хто може перевірити твою роботу перед передачею?',
    'Кто может проверить твою работу перед передачей?',
  ],
  'Who needs a handoff now that the task is complete?': [
    'Кому передати результат завершеного завдання?',
    'Кому передать результат выполненной задачи?',
  ],

  'Check the deployed version before any integration work.': [
    'Спершу перевір розгорнуту версію, потім починай інтеграцію.',
    'Сначала проверь развёрнутую версию, затем начинай интеграцию.',
  ],
  'The updates disagree. Confirm the contract before starting the adapter.': [
    'Оновлення суперечать одне одному. Уточни контракт API перед роботою над адаптером.',
    'Обновления противоречат друг другу. Уточни контракт API перед работой над адаптером.',
  ],
  'The contract is changing. Leave the adapter on hold and work independently.':
    [
      'Контракт API змінюється. Відклади адаптер і займися незалежною частиною роботи.',
      'Контракт API меняется. Отложи адаптер и займись независимой частью работы.',
    ],
  'The contract may change. Leave the adapter on hold and work independently.':
    [
      'Контракт API може змінитися. Відклади адаптер і займися незалежною частиною роботи.',
      'Контракт API может измениться. Отложи адаптер и займись независимой частью работы.',
    ],
  'One dependency is still unconfirmed. Keep the adapter on hold and ask for clarification.':
    [
      'Одну залежність ще не підтверджено. Відклади адаптер і уточни деталі.',
      'Одна зависимость ещё не подтверждена. Отложи адаптер и уточни детали.',
    ],
  'The simulated v2 check on staging build 184 passed. A person can now review the connection.':
    [
      'Демонстраційна перевірка v2 на збірці 184 пройшла успішно. Тепер підключення має перевірити людина.',
      'Демонстрационная проверка v2 на сборке 184 прошла успешно. Теперь подключение должен проверить человек.',
    ],
  'The format and cursor are stable. Work can start with sample data. The live connection still needs verification.':
    [
      'Формат і курсор стабільні. Починай із тестових даних. Підключення до сервісу ще треба перевірити.',
      'Формат и курсор стабильны. Начни с тестовых данных. Подключение к сервису ещё нужно проверить.',
    ],
  'The format and cursor are stable. Work can start with sample data. Build 183 does not verify build 184.':
    [
      'Формат і курсор стабільні. Починай із тестових даних. Перевірили збірку 183, а збірку 184 ще треба перевірити.',
      'Формат и курсор стабильны. Начни с тестовых данных. Проверили сборку 183, а сборку 184 ещё нужно проверить.',
    ],

  'Verify the search contract': [
    'Перевір контракт пошукового API',
    'Проверь контракт поискового API',
  ],
  'Clarify the search dependency': [
    'Уточни залежність від пошуку',
    'Уточни зависимость от поиска',
  ],
  'Check the response format and pagination on staging.': [
    'Перевір формат відповіді та пагінацію на тестовому сервері.',
    'Проверь формат ответа и пагинацию на тестовом сервере.',
  ],
  'Confirm the response format and cursor before handing off the adapter.': [
    'Підтвердь формат відповіді й курсор перед передачею адаптера.',
    'Подтверди формат ответа и курсор перед передачей адаптера.',
  ],
  'Send a verified result through your team’s review process.': [
    'Передай перевірений результат на розгляд команди.',
    'Передай проверенный результат на рассмотрение команды.',
  ],
  'Review the simulated result with the adapter owner.': [
    'Обговори демонстраційний результат із відповідальним за адаптер.',
    'Обсуди демонстрационный результат с ответственным за адаптер.',
  ],
  'Run the search v2 check on staging build 184.': [
    'Перевір пошук v2 на тестовій збірці 184.',
    'Проверь поиск v2 на тестовой сборке 184.',
  ],
  'Review the live connection': [
    'Перевір підключення до сервісу',
    'Проверь подключение к сервису',
  ],
  'Build the adapter with sample data': [
    'Розробляй адаптер на тестових даних',
    'Разрабатывай адаптер на тестовых данных',
  ],
  'Review the check with the search owner before connecting.': [
    'Перед підключенням обговори результат із відповідальним за пошук.',
    'Перед подключением обсуди результат с ответственным за поиск.',
  ],
  'Keep the service disconnected. Ask the search owner to verify the target build.':
    [
      'Поки що не підключай сервіс. Попроси відповідального за пошук перевірити потрібну збірку.',
      'Пока не подключай сервис. Попроси ответственного за поиск проверить нужную сборку.',
    ],
  'Keep the service disconnected. Ask the search owner to verify v2 on staging build 184.':
    [
      'Поки що не підключай сервіс. Попроси відповідального за пошук перевірити v2 на тестовій збірці 184.',
      'Пока не подключай сервис. Попроси ответственного за поиск проверить v2 на тестовой сборке 184.',
    ],
  'Switch to the keyboard shortcut': [
    'Перемкнися на сполучення клавіш',
    'Переключись на сочетание клавиш',
  ],
  'Switch to independent work': [
    'Візьми завдання, яке не залежить від API',
    'Возьми задачу, которая не зависит от API',
  ],
  'Prepare adapter error tests': [
    'Підготуй перевірки обробки помилок в адаптері',
    'Подготовь проверки обработки ошибок в адаптере',
  ],
  'Draft timeout and cancellation test cases without assuming a response format or cursor.':
    [
      'Опиши сценарії тайм-ауту та скасування запиту без прив’язки до формату відповіді чи курсора.',
      'Опиши сценарии тайм-аута и отмены запроса без привязки к формату ответа или курсору.',
    ],
  'Keep the service disconnected until the API owner confirms the contract and verifies the target build.':
    [
      'Поки відповідальний за API не підтвердить контракт і не перевірить потрібну збірку, залиш сервіс відключеним.',
      'Пока ответственный за API не подтвердит контракт и не проверит нужную сборку, оставь сервис отключённым.',
    ],
  'Hold the adapter': ['Відклади адаптер', 'Отложи адаптер'],
  'Ask for the missing confirmation before starting integration.': [
    'Запитай про відсутнє підтвердження перед початком інтеграції.',
    'Запроси недостающее подтверждение перед началом интеграции.',
  ],
  'Clarify what would unblock your work': [
    'Уточни, що допоможе розблокувати роботу',
    'Уточни, что поможет разблокировать работу',
  ],
  'Describe the dependency and the smallest change that would let you continue.':
    [
      'Опиши залежність і мінімальну зміну, яка дасть змогу продовжити роботу.',
      'Опиши зависимость и минимальное изменение, которое позволит продолжить работу.',
    ],
  'Arrange a review': ['Домовся про перевірку', 'Договорись о проверке'],
  'Prepare the change and the checks a reviewer should see.': [
    'Підготуй зміни й результати перевірок для рецензента.',
    'Подготовь изменения и результаты проверок для рецензента.',
  ],
  'Confirm your handoff': [
    'Підтвердь передачу роботи',
    'Подтверди передачу работы',
  ],
  'Pass along the result and check for remaining dependencies.': [
    'Передай результат і перевір решту залежностей.',
    'Передай результат и проверь остальные зависимости.',
  ],
  'Review the shared handoff': [
    'Переглянь спільний план передачі роботи',
    'Проверь общий план передачи работы',
  ],
  'Check the project dependency': [
    'Перевір залежність у проєкті',
    'Проверь зависимость в проекте',
  ],
  'Check whether sample responses are enough for your next task.': [
    'Перевір, чи вистачить прикладів відповідей для наступного завдання.',
    'Проверь, хватит ли примеров ответов для следующей задачи.',
  ],
  'Check which parts of your work can proceed independently of the adapter.': [
    'Перевір, що можна зробити незалежно від адаптера.',
    'Проверь, что можно сделать независимо от адаптера.',
  ],
}
