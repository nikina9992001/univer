import sqlite3
import asyncio
from telegram import Update, InlineKeyboardButton, InlineKeyboardMarkup
from telegram.ext import Application, CommandHandler, CallbackQueryHandler, ContextTypes, MessageHandler, filters, ConversationHandler
from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.cron import CronTrigger

# Этапы для заполнения формы
FIO, EQUIPMENT, SERIAL_NUMBER, GLPI_MARKED, SIGNED_ACT, COMMENT, STATUS, EDIT_TASK = range(8)

# Хранилище данных пользователей
user_data = {}

# Список разрешенных имен пользователей
ALLOWED_USERNAMES = ['', '']

# Функции для работы с базой данных
def connect_db():
    return sqlite3.connect('tasks.db')

def create_table():
    conn = connect_db()
    cursor = conn.cursor()
    cursor.execute('''
    CREATE TABLE IF NOT EXISTS tasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        task_number INTEGER,
        type TEXT,
        fio TEXT,
        equipment TEXT,
        serial_number TEXT,
        glpi_marked BOOLEAN,
        signed_act BOOLEAN,
        comment TEXT
    )
    ''')
    conn.commit()
    conn.close()

def create_task_counter_table():
    conn = connect_db()
    cursor = conn.cursor()
    cursor.execute('''
    CREATE TABLE IF NOT EXISTS task_counter (
        id INTEGER PRIMARY KEY,
        last_task_number INTEGER
    )
    ''')
    conn.commit()
    conn.close()

def get_next_task_number():
    conn = connect_db()
    cursor = conn.cursor()
    
    cursor.execute('SELECT last_task_number FROM task_counter WHERE id = 1')
    row = cursor.fetchone()
    
    if row:
        last_task_number = row[0]
        next_task_number = last_task_number + 1
        cursor.execute('UPDATE task_counter SET last_task_number = ? WHERE id = 1', (next_task_number,))
    else:
        next_task_number = 1
        cursor.execute('INSERT INTO task_counter (id, last_task_number) VALUES (1, ?)', (next_task_number,))
    
    conn.commit()
    conn.close()
    return next_task_number

def save_task(task_info):
    conn = connect_db()
    cursor = conn.cursor()
    cursor.execute('''
    INSERT INTO tasks (task_number, type, fio, equipment, serial_number, glpi_marked, signed_act, comment)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ''', (task_info['task_number'], task_info['type'], task_info['fio'], task_info['equipment'],
          task_info['serial_number'], task_info['glpi_marked'], task_info['signed_act'], task_info['comment']))
    conn.commit()
    conn.close()

def update_task(task_id, field, value):
    conn = connect_db()
    cursor = conn.cursor()
    cursor.execute(f'UPDATE tasks SET {field} = ? WHERE id = ?', (value, task_id))
    conn.commit()
    conn.close()

def get_all_tasks():
    conn = connect_db()
    cursor = conn.cursor()
    cursor.execute('SELECT * FROM tasks')
    tasks = cursor.fetchall()
    conn.close()
    return tasks

def get_task_by_id(task_id):
    conn = connect_db()
    cursor = conn.cursor()
    cursor.execute('SELECT * FROM tasks WHERE id = ?', (task_id,))
    task = cursor.fetchone()
    conn.close()
    return task

# Функции для обработки ввода пользователя
async def start(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    user_id = update.message.from_user.id if update.message else update.callback_query.from_user.id
    username = update.message.from_user.username if update.message else update.callback_query.from_user.username

    # Проверка, разрешен ли доступ пользователю
    if username not in ALLOWED_USERNAMES:
        await update.message.reply_text("У вас нет доступа к этому боту.")
        return

    if user_id in user_data:
        await update.message.reply_text("У вас есть незавершенная задача. Пожалуйста, завершите её перед началом новой.")
        return

    keyboard = [
        [
            InlineKeyboardButton("Возврат оборудования", callback_data='return_equipment'),
            InlineKeyboardButton("Выдача оборудования", callback_data='issue_equipment'),
        ],
        [
            InlineKeyboardButton("Статус", callback_data='status')
        ]
    ]
    reply_markup = InlineKeyboardMarkup(keyboard)
    
    if update.message:
        await update.message.reply_text('Привет, я Sauron, бот который наблюдает за сохранностью Прелести и вашего оборудования. Пожалуйста, выберите действие:', reply_markup=reply_markup)
    else:
        await update.callback_query.message.reply_text('Пожалуйста, выберите действие:', reply_markup=reply_markup)

async def button(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    query = update.callback_query
    await query.answer()
    user_id = query.from_user.id

    if query.data in ['return_equipment', 'issue_equipment']:
        if user_id in user_data:
            await query.edit_message_text("У вас есть незавершенная задача. Пожалуйста, завершите её перед началом новой.")
            return STATUS

        task_number = get_next_task_number()
        user_data[user_id] = {"task_number": task_number, "type": query.data}
        
        await query.edit_message_text(text=f"Номер задачи: {task_number}\nПожалуйста, введите ФИО:")
        return FIO

    elif query.data == 'status':
        tasks = get_all_tasks()
        completed_tasks = ""
        pending_tasks = ""
        pending_task_buttons = []

        for idx, task in enumerate(tasks):
            task_id, task_number, task_type, fio, equipment, serial_number, glpi_marked, signed_act, comment = task
            status_color = "\u2705" if glpi_marked and signed_act else "\u274C"
            task_summary = (
                f"Задача #{task_number}\n"
                f"Тип: {'Возврат оборудования' if task_type == 'return_equipment' else 'Выдача оборудования'}\n"
                f"ФИО: {fio}\n"
                f"Оборудование: {equipment}\n"
                f"Серийный номер: {serial_number}\n"
                f"Отмечено в GLPI: {'Да' if glpi_marked else 'Нет'}\n"
                f"Подписан Акт: {'Да' if signed_act else 'Нет'}\n"
                f"Комментарий: {comment}\n"
                f"Статус: {status_color}\n\n"
            )
            if glpi_marked and signed_act:
                completed_tasks += task_summary
            else:
                pending_tasks += task_summary
                pending_task_buttons.append([InlineKeyboardButton(f"Редактировать #{task_number}", callback_data=f"edit_{task_id}")])

        tasks_summary = "Выполненные задачи :\n" + completed_tasks if completed_tasks else "Нет выполненных задач."
        tasks_summary += "\n\nНе выполненные задач :\n" + pending_tasks if pending_tasks else "\nНет невыполненных задач."
        
        if pending_task_buttons:
            pending_task_buttons.append([InlineKeyboardButton("Назад", callback_data='back_to_start')])
            reply_markup = InlineKeyboardMarkup(pending_task_buttons)
        else:
            reply_markup = InlineKeyboardMarkup([[InlineKeyboardButton("Назад", callback_data='back_to_start')]])

        await query.edit_message_text(tasks_summary, reply_markup=reply_markup)
        return STATUS

    elif query.data.startswith('edit_'):
        task_id = int(query.data.split('_')[1])
        task = get_task_by_id(task_id)
        
        if not task:
            await query.edit_message_text("Задача не найдена.")
            return STATUS
        
        _, task_number, task_type, _, _, _, glpi_marked, signed_act, _ = task
        
        keyboard = [
            [InlineKeyboardButton(f"Отмечено в GLPI - Да", callback_data=f"edit_glpi_{task_id}_yes")],
            [InlineKeyboardButton(f"Отмечено в GLPI - Нет", callback_data=f"edit_glpi_{task_id}_no")],
            [InlineKeyboardButton(f"Подписан Акт - Да", callback_data=f"edit_signed_{task_id}_yes")],
            [InlineKeyboardButton(f"Подписан Акт - Нет", callback_data=f"edit_signed_{task_id}_no")],
        ]
        reply_markup = InlineKeyboardMarkup(keyboard)
        await query.edit_message_text(f"Редактирование задачи #{task_number}\nВыберите, что нужно изменить:", reply_markup=reply_markup)
        return EDIT_TASK
    
    elif query.data == 'back_to_start':
        await start(update, context)
        return ConversationHandler.END

async def edit_task(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    query = update.callback_query
    await query.answer()

    data = query.data.split('_')
    field = data[1]
    task_id = int(data[2])
    value = data[3] == 'yes'

    if field == 'glpi':
        update_task(task_id, 'glpi_marked', value)
    elif field == 'signed':
        update_task(task_id, 'signed_act', value)

    await query.edit_message_text("Задача обновлена.")
    await start(update, context)
    return ConversationHandler.END

async def fio(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    user_id = update.message.from_user.id
    user_data[user_id]['fio'] = update.message.text
    await update.message.reply_text("Введите название оборудования:")
    return EQUIPMENT

async def equipment(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    user_id = update.message.from_user.id
    user_data[user_id]['equipment'] = update.message.text
    await update.message.reply_text("Введите серийный номер:")
    return SERIAL_NUMBER

async def serial_number(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    user_id = update.message.from_user.id
    user_data[user_id]['serial_number'] = update.message.text
    keyboard = [
        [InlineKeyboardButton("Да", callback_data='glpi_yes')],
        [InlineKeyboardButton("Нет", callback_data='glpi_no')]
    ]
    reply_markup = InlineKeyboardMarkup(keyboard)
    await update.message.reply_text("Оборудование отмечено в GLPI?", reply_markup=reply_markup)
    return GLPI_MARKED

async def glpi_marked(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    query = update.callback_query
    await query.answer()
    user_id = query.from_user.id
    user_data[user_id]['glpi_marked'] = query.data == 'glpi_yes'
    keyboard = [
        [InlineKeyboardButton("Да", callback_data='signed_yes')],
        [InlineKeyboardButton("Нет", callback_data='signed_no')]
    ]
    reply_markup = InlineKeyboardMarkup(keyboard)
    await query.edit_message_text("Акт подписан?", reply_markup=reply_markup)
    return SIGNED_ACT

async def signed_act(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    query = update.callback_query
    await query.answer()
    user_id = query.from_user.id
    user_data[user_id]['signed_act'] = query.data == 'signed_yes'
    await query.edit_message_text("Введите комментарий:")
    return COMMENT

async def comment(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    user_id = update.message.from_user.id
    user_data[user_id]['comment'] = update.message.text

    task_info = user_data.pop(user_id)
    save_task(task_info)

    await update.message.reply_text("Задача сохранена успешно!")
    await start(update, context)  # Возвращаемся в главное меню
    return ConversationHandler.END

async def send_daily_reminders(bot):
    tasks = get_all_tasks()
    pending_tasks = [task for task in tasks if not (task[6] and task[7])]

    if pending_tasks:
        message = "Список незавершенных задач:\n"
        for task in pending_tasks:
            task_number, fio, equipment = task[1], task[3], task[4]
            message += f"Задача #{task_number}, ФИО: {fio}, Оборудование: {equipment}\n"
    else:
        message = "Все задачи выполнены."

    chat_id = ""
    await bot.send_message(chat_id=chat_id, text=message)

async def send_evening_reminder(bot):
    message = "Привет, проверь, пожалуйста все ли созданы задачи за сегодняшний день, и все ли задачи выполнены."
    chat_id = ""
    await bot.send_message(chat_id=chat_id, text=message)

def main() -> None:
    create_table()  # Создание таблицы в базе данных
    create_task_counter_table()  # Создание таблицы для хранения счетчика задач

    application = Application.builder().token("blblblbllblb").build()

    # Планировщик для напоминаний
    scheduler = BackgroundScheduler()

    def daily_reminder():
        asyncio.run(send_daily_reminders(application.bot))

    def evening_reminder():
        asyncio.run(send_evening_reminder(application.bot))

    scheduler.add_job(daily_reminder, CronTrigger(hour=11, minute=00), id='daily_reminder')
    scheduler.add_job(evening_reminder, CronTrigger(hour=17, minute=00), id='evening_reminder')
    scheduler.start()

    conv_handler = ConversationHandler(
        entry_points=[CallbackQueryHandler(button, pattern='return_equipment|issue_equipment|status')],
        states={
            FIO: [MessageHandler(filters.TEXT & ~filters.COMMAND, fio)],
            EQUIPMENT: [MessageHandler(filters.TEXT & ~filters.COMMAND, equipment)],
            SERIAL_NUMBER: [MessageHandler(filters.TEXT & ~filters.COMMAND, serial_number)],
            GLPI_MARKED: [CallbackQueryHandler(glpi_marked, pattern='glpi_yes|glpi_no')],
            SIGNED_ACT: [CallbackQueryHandler(signed_act, pattern='signed_yes|signed_no')],
            COMMENT: [MessageHandler(filters.TEXT & ~filters.COMMAND, comment)],
            STATUS: [CallbackQueryHandler(button, pattern='edit_|status|back_to_start')],
            EDIT_TASK: [CallbackQueryHandler(edit_task, pattern='edit_glpi_|edit_signed_')]
        },
        fallbacks=[],
        per_message=False
    )

    application.add_handler(CommandHandler("start", start))
    application.add_handler(conv_handler)

    application.run_polling()

if __name__ == '__main__':
    main()
