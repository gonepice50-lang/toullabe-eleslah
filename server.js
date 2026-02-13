const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const path = require('path');
const http = require('http');
const socketIo = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = socketIo(server);

// إعداد multer لرفع الملفات
const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, 'uploads/');
    },
    filename: function (req, file, cb) {
        cb(null, Date.now() + '-' + file.originalname);
    }
});
const upload = multer({ storage: storage });

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static('public'));
app.use('/uploads', express.static('uploads'));

// إعداد الجلسات
app.use(session({
    secret: 'secret_key',
    resave: false,
    saveUninitialized: false
}));

// قاعدة بيانات بسيطة (في الذاكرة)
let users = [];
let rooms = [];
let messages = {};

// الصفحة الرئيسية
app.get('/', (req, res) => {
    res.sendFile(__dirname + '/index.html');
});

// تسجيل الدخول
app.post('/login', async (req, res) => {
    const { username, password } = req.body;
    const user = users.find(u => u.username === username);
    
    if (user && await bcrypt.compare(password, user.password)) {
        req.session.user = user;
        res.json({ success: true, user: username });
    } else {
        res.json({ success: false, message: 'خطأ في اسم المستخدم أو كلمة المرور' });
    }
});

// إنشاء حساب جديد
app.post('/register', async (req, res) => {
    const { username, password } = req.body;
    
    if (users.find(u => u.username === username)) {
        return res.json({ success: false, message: 'المستخدم موجود بالفعل' });
    }
    
    const hashedPassword = await bcrypt.hash(password, 10);
    const user = { username, password: hashedPassword };
    users.push(user);
    
    res.json({ success: true, message: 'تم إنشاء الحساب بنجاح' });
});

// إنشاء قسم جديد
app.post('/create-room', (req, res) => {
    if (!req.session.user) {
        return res.status(401).json({ success: false, message: 'غير مسجل الدخول' });
    }
    
    const roomCode = Math.random().toString(36).substring(2, 8).toUpperCase();
    const room = {
        name: req.body.name,
        code: roomCode,
        creator: req.session.user.username,
        users: [req.session.user.username]
    };
    
    rooms.push(room);
    messages[roomCode] = [];
    
    res.json({ success: true, room });
});

// الانضمام إلى قسم بكود
app.post('/join-room', (req, res) => {
    if (!req.session.user) {
        return res.status(401).json({ success: false, message: 'غير مسجل الدخول' });
    }
    
    const room = rooms.find(r => r.code === req.body.code);
    if (!room) {
        return res.json({ success: false, message: 'القسم غير موجود' });
    }
    
    if (!room.users.includes(req.session.user.username)) {
        room.users.push(req.session.user.username);
    }
    
    res.json({ success: true, room });
});

// رفع ملف
app.post('/upload', upload.single('file'), (req, res) => {
    if (!req.session.user) {
        return res.status(401).json({ success: false, message: 'غير مسجل الدخول' });
    }
    
    const fileUrl = '/uploads/' + req.file.filename;
    res.json({ 
        success: true, 
        fileUrl: fileUrl,
        fileName: req.file.originalname,
        fileType: req.file.mimetype
    });
});

// البحث
app.get('/search', (req, res) => {
    const query = req.query.q;
    if (!query) return res.json({ users: [], rooms: [] });
    
    const foundUsers = users.filter(u => u.username.includes(query));
    const foundRooms = rooms.filter(r => r.name.includes(query));
    
    res.json({ users: foundUsers, rooms: foundRooms });
});

// Socket.io للمحادثات الفورية
io.on('connection', (socket) => {
    console.log('مستخدم متصل');
    
    socket.on('join-room', (roomCode, username) => {
        socket.join(roomCode);
        socket.roomCode = roomCode;
        socket.username = username;
        
        // إرسال الرسائل السابقة
        if (messages[roomCode]) {
            socket.emit('previous-messages', messages[roomCode]);
        }
    });
    
    socket.on('send-message', (data) => {
        const message = {
            username: data.username,
            text: data.text,
            time: new Date().toLocaleTimeString(),
            type: 'text'
        };
        
        if (!messages[data.roomCode]) {
            messages[data.roomCode] = [];
        }
        messages[data.roomCode].push(message);
        
        io.to(data.roomCode).emit('new-message', message);
    });
    
    socket.on('send-file', (data) => {
        const message = {
            username: data.username,
            fileUrl: data.fileUrl,
            fileName: data.fileName,
            time: new Date().toLocaleTimeString(),
            type: 'file'
        };
        
        if (!messages[data.roomCode]) {
            messages[data.roomCode] = [];
        }
        messages[data.roomCode].push(message);
        
        io.to(data.roomCode).emit('new-message', message);
    });
    
    socket.on('disconnect', () => {
        console.log('مستخدم غير متصل');
    });
});

// إنشاء مجلد uploads إذا لم يكن موجوداً
const fs = require('fs');
if (!fs.existsSync('uploads')) {
    fs.mkdirSync('uploads');
}

// تشغيل الخادم
const PORT = 3000;
server.listen(PORT, () => {
    console.log(`الخادم يعمل على http://localhost:${PORT}`);
}); 