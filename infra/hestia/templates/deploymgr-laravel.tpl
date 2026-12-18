# DeployManager — Secure Laravel HestiaCP HTTP Template
server {
    listen      %ip%:%proxy_port%;
    server_name %domain_idn% %alias_idn%;
    root        %docroot%;
    index       index.php index.html;

    location ~ /\.(?!well-known).* {
        deny all;
        return 404;
    }

    location ~* ^/(composer\.(json|lock)|package(-lock)?\.json|vite\.config\..*|artisan|vendor/) {
        deny all;
        return 404;
    }

    include %home%/%user%/conf/web/%domain%/nginx.forcessl.conf*;

    location / {
        proxy_pass http://%ip%:%web_port%;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location ~* ^.+\.(%proxy_extensions%)$ {
        expires 30d;
        add_header Cache-Control "public, immutable";
        try_files $uri @fallback;
    }

    location @fallback {
        proxy_pass http://%ip%:%web_port%;
    }

    include %home%/%user%/conf/web/%domain%/nginx.conf_*;
}
